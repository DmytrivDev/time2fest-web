// Свіжий завантажувач YouTube `/yt/iframe_api.live.js` (ytLoader.ts): Worker бере youtube.com/iframe_api сам, без даних
// відвідувача, перевіряє вміст, ніколи не передає Set-Cookie, кешує свіжу (10 хв) і останню добру (30 днів) копії.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EdgeCache } from '../src/env';
import worker from '../src/index';
import {
  YT_CACHE_PATHS,
  YT_FETCH_TIMEOUT_MS,
  YT_LIVE_PATH,
  YT_UPSTREAM,
  isValidYtLoader,
  serveYtLoader,
  type YtLoaderDeps,
} from '../src/ytLoader';

/** Справжня копія з youtube.com (public/yt/iframe_api.js, `pnpm sync:yt`). */
const REAL = readFileSync(new URL('../../../public/yt/iframe_api.js', import.meta.url), 'utf8');
const OTHER_HASH = REAL.replace(/\\\/s\\\/player\\\/[A-Za-z0-9_-]+\\\//, '\\/s\\/player\\/abcd1234\\/');
const HOST = 'https://rehearsal.time2fest.com';
const req = (method = 'GET', headers: Record<string, string> = {}) => new Request(HOST + YT_LIVE_PATH, { method, headers });

class MemCache implements EdgeCache {
  store = new Map<string, { body: string; cc: string | null }>();
  async match(key: Request) {
    const e = this.store.get(key.url);
    return e ? new Response(e.body, { headers: e.cc ? { 'Cache-Control': e.cc } : {} }) : undefined;
  }
  async put(key: Request, res: Response) {
    this.store.set(key.url, { body: await res.text(), cc: res.headers.get('cache-control') });
  }
}

function setup(respond: (input: string, init: RequestInit) => Promise<Response>, cache: MemCache | null = new MemCache()) {
  const calls: { input: string; init: RequestInit }[] = [];
  const pending: Promise<unknown>[] = [];
  const deps: YtLoaderDeps = {
    fetch: (input, init) => {
      calls.push({ input, init });
      return respond(input, init);
    },
    ...(cache ? { cache } : {}),
    waitUntil: (p) => void pending.push(p),
  };
  const settle = () => Promise.all(pending);
  return { calls, deps, cache, settle };
}

const upstream = (body: string, status = 200, headers: Record<string, string> = {}) =>
  async () => new Response(body, { status, headers: { 'Content-Type': 'text/javascript', ...headers } });

afterEach(() => {
  vi.useRealTimers();
});

describe('isValidYtLoader', () => {
  it('справжній файл — так; інший хеш — так', () => {
    expect(isValidYtLoader(REAL)).toBe(true);
    expect(isValidYtLoader(OTHER_HASH)).toBe(true);
  });
  it('без onYTReady, завеликий, сторінка згоди, чужий домен, чужий шлях — ні', () => {
    expect(isValidYtLoader(REAL.replaceAll('onYTReady', 'onXReady'))).toBe(false);
    expect(isValidYtLoader(REAL + ' '.repeat(20_001))).toBe(false);
    expect(isValidYtLoader('<!doctype html><html>consent.youtube.com</html>'.padEnd(500, ' '))).toBe(false);
    expect(isValidYtLoader(REAL.replace('www.youtube.com\\/s\\/player', 'evil.example\\/s\\/player'))).toBe(false);
    expect(isValidYtLoader(REAL.replace('"host":"https://www.youtube.com"', '"host":"https://evil.example"'))).toBe(false);
    expect(isValidYtLoader(REAL.replace('www-widgetapi.vflset', 'other.vflset'))).toBe(false);
  });
});

describe('serveYtLoader', () => {
  it('добрий вміст: 200, text/javascript, без Set-Cookie; свіжа й остання добра копії в кеші', async () => {
    const t = setup(upstream(REAL, 200, { 'Set-Cookie': 'YSC=abc; Domain=.youtube.com', 'X-Other': '1' }));
    const res = await serveYtLoader(req('GET', { Cookie: 'sid=visitor', 'CF-Connecting-IP': '203.0.113.9', 'User-Agent': 'Visitor/1' }), t.deps);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('x-other')).toBeNull();
    expect(res.headers.get('x-t2f-yt-loader')).toBe('live');
    expect(await res.text()).toBe(REAL);
    await t.settle();
    expect(t.cache!.store.get(HOST + YT_CACHE_PATHS.fresh)?.cc).toBe('public, max-age=600');
    expect(t.cache!.store.get(HOST + YT_CACHE_PATHS.lastGood)?.cc).toBe('public, max-age=2592000');
  });

  it('запит до YouTube новий і мінімальний: жодного заголовка, cookie чи IP відвідувача, без редиректів', async () => {
    const t = setup(upstream(REAL));
    await serveYtLoader(req('GET', { Cookie: 'sid=visitor', 'CF-Connecting-IP': '203.0.113.9', 'X-Forwarded-For': '203.0.113.9', 'User-Agent': 'Visitor/1' }), t.deps);
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0]!.input).toBe(YT_UPSTREAM);
    const h = new Headers(t.calls[0]!.init.headers);
    expect([...h.keys()]).toEqual(['accept']);
    expect(t.calls[0]!.init.redirect).toBe('manual');
  });

  it('свіжа копія в кеші — YouTube не питаємо', async () => {
    const t = setup(upstream(REAL));
    await serveYtLoader(req(), t.deps);
    await t.settle();
    const res = await serveYtLoader(req(), t.deps);
    expect(res.headers.get('x-t2f-yt-loader')).toBe('cache');
    expect(t.calls).toHaveLength(1);
  });

  it('поганий вміст без останньої доброї — 503 no-store', async () => {
    const t = setup(upstream('<html>consent</html>'.padEnd(400, ' ')));
    const res = await serveYtLoader(req(), t.deps);
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('не 200 (редирект на згоду, 500) — не наш файл', async () => {
    for (const status of [302, 500]) {
      const t = setup(upstream(REAL, status));
      expect((await serveYtLoader(req(), t.deps)).status).toBe(503);
    }
  });

  it('поганий вміст, але є остання добра — віддаємо її і ставимо як «свіжу» на хвилину', async () => {
    const t = setup(upstream('nope'.padEnd(400, ' ')));
    await t.cache!.put(new Request(HOST + YT_CACHE_PATHS.lastGood), new Response(OTHER_HASH));
    const res = await serveYtLoader(req(), t.deps);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-t2f-yt-loader')).toBe('last-good');
    expect(await res.text()).toBe(OTHER_HASH);
    await t.settle();
    expect(t.cache!.store.get(HOST + YT_CACHE_PATHS.fresh)?.cc).toBe('public, max-age=60');
  });

  it('YouTube мовчить — за таймаутом остання добра; без неї — 503', async () => {
    vi.useFakeTimers();
    const hang = (_i: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    const t = setup(hang);
    await t.cache!.put(new Request(HOST + YT_CACHE_PATHS.lastGood), new Response(REAL));
    const p = serveYtLoader(req(), t.deps);
    await vi.advanceTimersByTimeAsync(YT_FETCH_TIMEOUT_MS);
    const res = await p;
    expect(res.headers.get('x-t2f-yt-loader')).toBe('last-good');

    const t2 = setup(hang);
    const p2 = serveYtLoader(req(), t2.deps);
    await vi.advanceTimersByTimeAsync(YT_FETCH_TIMEOUT_MS);
    expect((await p2).status).toBe(503);
  });

  it('без Cache API — працює напряму', async () => {
    const t = setup(upstream(REAL), null);
    expect((await serveYtLoader(req(), t.deps)).status).toBe(200);
  });

  it('HEAD без тіла; POST — 405', async () => {
    const t = setup(upstream(REAL));
    const head = await serveYtLoader(req('HEAD'), t.deps);
    expect(head.status).toBe(200);
    expect(head.body).toBeNull();
    expect((await serveYtLoader(req('POST'), t.deps)).status).toBe(405);
  });
});

describe('Worker entry', () => {
  it('/yt/iframe_api.live.js іде в ytLoader, не в статику', async () => {
    const assets = vi.fn(async () => new Response('static'));
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => new Response(REAL, { headers: { 'Set-Cookie': 'YSC=1' } })) as typeof fetch;
    try {
      const res = await worker.fetch(req(), { EDGE_ENV: 'rehearsal', ASSETS: { fetch: assets } }, { waitUntil: () => {} });
      expect(res.status).toBe(200);
      expect(res.headers.get('set-cookie')).toBeNull();
      expect(await res.text()).toBe(REAL);
      expect(assets).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('wrangler.json: run_worker_first покриває свіжий завантажувач, статична копія — з ASSETS', () => {
  const config = JSON.parse(readFileSync(new URL('../wrangler.json', import.meta.url), 'utf8')) as {
    env: Record<string, { assets: { run_worker_first: string[] } }>;
  };
  const re = (p: string) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
  const runsFirst = (patterns: string[], path: string) =>
    patterns.filter((p) => !p.startsWith('!')).some((p) => re(p).test(path)) &&
    !patterns.filter((p) => p.startsWith('!')).some((p) => re(p.slice(1)).test(path));
  for (const name of ['rehearsal', 'production']) {
    it(name, () => {
      const first = config.env[name]!.assets.run_worker_first;
      expect(runsFirst(first, YT_LIVE_PATH)).toBe(true);
      expect(runsFirst(first, '/yt/iframe_api.js')).toBe(false);
    });
  }
});

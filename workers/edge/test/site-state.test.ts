// Стан сайту (2026-12-22): читання KV (успіх / помилка з останнім відомим / ключа немає), підміна сторінок на `/__fest`,
// 404 для прямих `/__fest`, `GET /api/state`, і що наявні маршрути не змінились. Запуск у Node зі заглушками ASSETS і KV.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import type { EdgeEnv } from '../src/env';
import { KV_CACHE_TTL, MEMO_MS, readSiteState, resetSiteStateMemory, type StateKv } from '../src/siteState';

/** Файли пакета: шлях запиту ASSETS → тіло (HTML за `…/`, як `html_handling: force-trailing-slash`). */
const FILES: Record<string, { body: string; type: string }> = {
  '/': { body: 'pre home', type: 'text/html' },
  '/pass/': { body: 'pre pass', type: 'text/html' },
  '/pricing/': { body: 'pre pricing', type: 'text/html' },
  '/pass/index.txt': { body: 'pre rsc', type: 'text/plain' },
  '/s/': { body: 'pre share', type: 'text/html' },
  '/_next/static/a.js': { body: 'js', type: 'application/javascript' },
  '/__fest/': { body: 'fest home', type: 'text/html' },
  '/__fest/pass/': { body: 'fest pass', type: 'text/html' },
  '/__fest/pass/index.txt': { body: 'fest rsc', type: 'text/plain' },
  '/__fest/pass/__next.pass.__PAGE__.txt': { body: 'fest seg', type: 'text/plain' },
  '/__fest/tv/': { body: 'fest tv', type: 'text/html' },
  '/__fest/s/': { body: 'fest share', type: 'text/html' },
  // Багатопоясна країна: у передстарті базової сторінки немає (лише переадресація на головний пояс), у святковому — є.
  '/country/au/sydney/': { body: 'pre sydney', type: 'text/html' },
  '/__fest/country/au/': { body: 'fest au', type: 'text/html' },
  '/__fest/country/au/sydney/': { body: 'fest sydney', type: 'text/html' },
};
/** `_redirects` пакета: ASSETS застосовує їх раніше за файли. Під `/__fest` правил немає (package-states.mjs). */
const REDIRECTS: Record<string, string> = { '/country/au/': '/country/au/sydney/' };
const calls: string[] = [];
const redirectModes: string[] = [];
const ASSETS = {
  fetch: async (req: Request): Promise<Response> => {
    const res = await assetsOnce(req);
    // Як прив'язка в workerd: запит з `redirect: 'follow'` (типовий для `new Request`) іде за переадресацією сам.
    const loc = res.headers.get('location');
    if (req.redirect === 'follow' && res.status >= 300 && res.status < 400 && loc) {
      return ASSETS.fetch(new Request(new URL(loc, req.url).toString(), { method: req.method, headers: req.headers }));
    }
    return res;
  },
};
async function assetsOnce(req: Request): Promise<Response> {
  {
    const p = new URL(req.url).pathname;
    calls.push(p);
    redirectModes.push(`${p} ${req.redirect}`);
    if (REDIRECTS[p]) return new Response(null, { status: 301, headers: { location: REDIRECTS[p] } });
    const f = FILES[p];
    if (f) return new Response(f.body, { status: 200, headers: { 'content-type': f.type, 'cache-control': 'public, max-age=0, must-revalidate' } });
    // Шлях без кінцевої риски до наявної сторінки — 307, як у ASSETS.
    if (FILES[`${p}/`]) return new Response(null, { status: 307, headers: { location: `${p}/` } });
    const notFound = p.startsWith('/__fest/') ? 'fest 404' : 'pre 404';
    return new Response(notFound, { status: 404, headers: { 'content-type': 'text/html' } });
  }
}

function kvOf(value: string | null | Error): StateKv & { reads: number; ttl: (number | undefined)[] } {
  const kv = {
    reads: 0,
    ttl: [] as (number | undefined)[],
    get: async (_key: string, opts?: { cacheTtl?: number }) => {
      kv.reads += 1;
      kv.ttl.push(opts?.cacheTtl);
      if (value instanceof Error) throw value;
      return value;
    },
  };
  return kv;
}

const env = (kv: StateKv | undefined, over: Partial<EdgeEnv> = {}): EdgeEnv => ({
  EDGE_ENV: 'production',
  ASSETS,
  ...(kv ? { SITE_STATE: kv } : {}),
  ...over,
});
const ctx = { waitUntil: () => undefined };
const MAIN = 'https://time2fest.com';
const go = (path: string, e: EdgeEnv, init: RequestInit = {}) => worker.fetch(new Request(`${MAIN}${path}`, init), e, ctx);

afterEach(() => {
  vi.restoreAllMocks();
});
beforeEach(() => {
  resetSiteStateMemory();
  calls.length = 0;
  redirectModes.length = 0;
});

describe('readSiteState', () => {
  it('KV ok: значення з KV, cacheTtl 60', async () => {
    const kv = kvOf('festive');
    expect(await readSiteState(kv, 0)).toEqual({ state: 'festive', known: true });
    expect(kv.ttl).toEqual([KV_CACHE_TTL]);
  });
  it('пам’ять ізоляту: у межах MEMO_MS не читає KV вдруге', async () => {
    const kv = kvOf('festive');
    await readSiteState(kv, 0);
    await readSiteState(kv, MEMO_MS - 1);
    expect(kv.reads).toBe(1);
    await readSiteState(kv, MEMO_MS);
    expect(kv.reads).toBe(2);
  });
  it('помилка KV з останнім відомим — останній відомий', async () => {
    await readSiteState(kvOf('festive'), 0);
    expect(await readSiteState(kvOf(new Error('kv down')), MEMO_MS * 2)).toEqual({ state: 'festive', known: true });
  });
  it('помилка KV без останнього відомого — prefest, але «невідомо»', async () => {
    expect(await readSiteState(kvOf(new Error('kv down')), 0)).toEqual({ state: 'prefest', known: false });
  });
  it('перша помилка KV у новому ізоляті - читає ще раз', async () => {
    const kv = kvOf('festive');
    const get = kv.get;
    let failed = false;
    kv.get = async (...a) => {
      if (failed) return get(...a);
      failed = true;
      throw new Error('kv hiccup');
    };
    expect(await readSiteState(kv, 0)).toEqual({ state: 'festive', known: true });
  });
  it('неправильне значення — як помилка', async () => {
    expect(await readSiteState(kvOf('party'), 0)).toEqual({ state: 'prefest', known: false });
  });
  it('ключа немає: останній відомий, інакше prefest (часом — ніколи)', async () => {
    expect(await readSiteState(kvOf(null), 0)).toEqual({ state: 'prefest', known: true });
    await readSiteState(kvOf('festive'), MEMO_MS * 2);
    expect(await readSiteState(kvOf(null), MEMO_MS * 4)).toEqual({ state: 'festive', known: true });
  });
  it('пробіли й перенос рядка в значенні не заважають', async () => {
    expect((await readSiteState(kvOf('festive\n'), 0)).state).toBe('festive');
  });
});

describe('GET /api/state', () => {
  it('відповідає край, без сервера: стан і no-store', async () => {
    const res = await go('/api/state', env(kvOf('festive')));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ state: 'festive' });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(calls).toEqual([]);
  });
  it('prefest, коли ключа немає', async () => {
    expect(await (await go('/api/state', env(kvOf(null)))).json()).toEqual({ state: 'prefest' });
  });
  it('KV недоступний і нічого не відомо — 503 (вкладка лишається, де є)', async () => {
    const res = await go('/api/state', env(kvOf(new Error('down'))));
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
  it('без прив’язки SITE_STATE — як раніше (prelaunch: 404 API)', async () => {
    const res = await go('/api/state', env(undefined, { EDGE_ENV: 'prelaunch' }));
    expect(res.status).toBe(404);
  });
});

describe('сторінки за станом', () => {
  it('prefest: звичайна статика, HTML і RSC з no-cache', async () => {
    const e = env(kvOf('prefest'));
    const home = await go('/', e);
    expect(await home.text()).toBe('pre home');
    expect(home.headers.get('cache-control')).toBe('no-cache');
    const rsc = await go('/pass/index.txt?_rsc=abc', e, { headers: { RSC: '1' } });
    expect(await rsc.text()).toBe('pre rsc');
    expect(rsc.headers.get('cache-control')).toBe('no-cache');
    expect(calls).not.toContain('/__fest/');
  });
  it('prefest: сторінки лише святкового стану — 404', async () => {
    const res = await go('/tv/', env(kvOf('prefest')));
    expect(res.status).toBe(404);
    expect(await res.text()).toBe('pre 404');
  });
  it('festive: HTML і RSC з /__fest, адреса в браузері та сама', async () => {
    const e = env(kvOf('festive'));
    expect(await (await go('/', e)).text()).toBe('fest home');
    const pass = await go('/pass/', e);
    expect(await pass.text()).toBe('fest pass');
    expect(pass.headers.get('cache-control')).toBe('no-cache');
    expect(await (await go('/pass/index.txt?_rsc=1', e)).text()).toBe('fest rsc');
    expect(await (await go('/pass/__next.pass.__PAGE__.txt', e)).text()).toBe('fest seg');
    expect(await (await go('/tv/', e)).text()).toBe('fest tv');
  });
  it('festive: переадресація на риску — без /__fest у Location', async () => {
    const res = await go('/tv', env(kvOf('festive')));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('/tv/');
  });
  it('festive: базова сторінка багатопоясної країни — святкова, 200 (переадресація лише передстарту її не затуляє)', async () => {
    const res = await go('/country/au/', env(kvOf('festive')));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('fest au');
  });
  it('prefest: базова сторінка багатопоясної країни — 301 на головний пояс', async () => {
    const res = await go('/country/au/', env(kvOf('prefest')));
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('/country/au/sydney/');
  });
  it('festive: запит до /__fest іде з redirect: manual — ASSETS не йде за переадресацією сам', async () => {
    await go('/tv', env(kvOf('festive')));
    expect(redirectModes).toContain('/__fest/tv manual');
    expect(redirectModes.some((m) => m.endsWith(' follow'))).toBe(false);
  });
  it('festive: переадресація з /__fest на звичайну адресу віддається браузеру, а не підміняє сторінку', async () => {
    REDIRECTS['/__fest/country/au/'] = '/country/au/sydney/';
    try {
      const res = await go('/country/au/', env(kvOf('festive')));
      expect(res.status).toBe(301);
      expect(res.headers.get('location')).toBe('/country/au/sydney/');
    } finally {
      delete REDIRECTS['/__fest/country/au/'];
    }
  });
  it('festive: сторінка лише передстарту (/pricing/) — звичайна', async () => {
    expect(await (await go('/pricing/', env(kvOf('festive')))).text()).toBe('pre pricing');
  });
  it('festive: немає ніде — 404-сторінка святкового стану', async () => {
    const res = await go('/nope/', env(kvOf('festive')));
    expect(res.status).toBe(404);
    expect(await res.text()).toBe('fest 404');
  });
  it('festive: статика не переходить у /__fest і не читає KV', async () => {
    const kv = kvOf('festive');
    const res = await go('/_next/static/a.js', env(kv));
    expect(await res.text()).toBe('js');
    expect(res.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
    expect(calls).toEqual(['/_next/static/a.js']);
    expect(kv.reads).toBe(0);
  });
  it('festive: коротке посилання /s/<id> — сторінка святкового стану', async () => {
    const res = await go('/s/abcdefgh', env(kvOf('festive')));
    expect(await res.text()).toBe('fest share');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
  });
  it('KV недоступний без останнього відомого — prefest для сторінок', async () => {
    expect(await (await go('/pass/', env(kvOf(new Error('down'))))).text()).toBe('pre pass');
  });
  it('KV недоступний після festive — сторінки лишаються festive', async () => {
    await go('/pass/', env(kvOf('festive')));
    // Пам’ять ізоляту (10 с) минула, «останній відомий» лишився.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + MEMO_MS * 3);
    expect(await (await go('/pass/', env(kvOf(new Error('down'))))).text()).toBe('fest pass');
  });
});

describe('прихований префікс і наявні маршрути', () => {
  it('прямий запит до /__fest/* — 404 без звернення до ASSETS', async () => {
    for (const p of ['/__fest/', '/__fest/pass/', '/__fest']) {
      const res = await go(p, env(kvOf('festive')));
      expect(res.status, p).toBe(404);
    }
    expect(calls).toEqual([]);
  });
  it('/api/time, /api/step і robots.txt — як раніше', async () => {
    const e = env(kvOf('festive'));
    const time = await go('/api/time', e);
    expect(time.status).toBe(200);
    expect(await time.json()).toHaveProperty('now');
    expect((await go('/api/step', e, { method: 'POST', body: '{}' })).status).toBeLessThan(500);
    const robots = await go('/robots.txt', env(kvOf('festive')), {});
    expect(robots.status).toBe(404); // у заглушці немає robots.txt: шлях не переходить у /__fest
    expect(calls).toContain('/robots.txt');
    expect(calls).not.toContain('/__fest/robots.txt');
  });
  it('robots.txt на дзеркалі — свій, закритий', async () => {
    const res = await worker.fetch(new Request('https://rehearsal.time2fest.com/robots.txt'), env(kvOf('festive')), ctx);
    expect(await res.text()).toContain('Disallow: /');
  });
  it('без прив’язки SITE_STATE сторінки не змінюються (немає no-cache)', async () => {
    const res = await go('/pass/', env(undefined));
    expect(await res.text()).toBe('pre pass');
    expect(res.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
  });
});

// Свіжий завантажувач YouTube IFrame API з нашого домену (SPEC-22b, 2026-12-22): `/yt/iframe_api.live.js`.
//
// Навіщо: сайт вантажить копію `public/yt/iframe_api.js` (рішення 2026-11-02: оригінал з youtube.com ставить cookies
// YouTube — YSC, VISITOR_INFO1_LIVE — ще до згоди). У копії зашита адреса `www-widgetapi.js` з хешем версії; коли
// YouTube її прибере, плеєр не стартує. Тоді браузер (lib/player/youtubeApi.ts) питає цю адресу: Worker сам бере
// https://www.youtube.com/iframe_api — новим запитом без заголовків, cookies та IP відвідувача — перевіряє вміст і
// віддає лише тіло. Set-Cookie YouTube до браузера не доходить, браузер на youtube.com/iframe_api не ходить.
//
// Кеш (Cache API, ключі під адресою запиту, у браузер не потрапляють):
// - `/yt/__edge/iframe_api.fresh` — 10 хв: щоб не питати YouTube на кожен запит;
// - `/yt/__edge/iframe_api.last-good` — 30 днів: остання перевірена копія, якщо YouTube не відповів чи віддав дивне.
// Немає ні свіжої, ні останньої доброї — 503 (браузер тоді відмовляється від YouTube і показує сцену).
import type { EdgeCache } from './env';

export const YT_LIVE_PATH = '/yt/iframe_api.live.js';
export const YT_UPSTREAM = 'https://www.youtube.com/iframe_api';
export const YT_FETCH_TIMEOUT_MS = 3_500;
export const YT_FRESH_TTL_S = 600;
export const YT_LAST_GOOD_TTL_S = 30 * 24 * 3600;
/** Скільки тримати останню добру копію як «свіжу», коли YouTube не відповів (щоб не питати його на кожен запит). */
export const YT_STALE_RETRY_TTL_S = 60;
/** Як у `scripts/sync_yt_loader.mjs`. */
export const YT_MAX_BYTES = 20_000;
/** Кеш у браузері. */
const BROWSER_MAX_AGE_S = 300;

/**
 * Адреса основного скрипта рівно такої форми (у файлі слеші екрановані: `'https:\/\/www.youtube.com\/s\/player\/…'`):
 * `https://www.youtube.com/s/player/<хеш>/www-widgetapi.vflset/www-widgetapi.js`.
 */
export const YT_WIDGET_URL_RE =
  /var scriptUrl = 'https:\\\/\\\/www\.youtube\.com\\\/s\\\/player\\\/[A-Za-z0-9_-]{4,64}\\\/www-widgetapi\.vflset\\\/www-widgetapi\.js';/;
/** Усі абсолютні адреси у файлі (екрановані чи ні) — лише на www.youtube.com. */
const ANY_URL_RE = /https?:(?:\\?\/){2}([^\\/'"\s]+)/g;

export const YT_CACHE_PATHS = {
  fresh: '/yt/__edge/iframe_api.fresh',
  lastGood: '/yt/__edge/iframe_api.last-good',
} as const;

export interface YtLoaderDeps {
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  cache?: EdgeCache;
  waitUntil?: (work: Promise<unknown>) => void;
}

/** Чи це справжній завантажувач YouTube: розмір, `onYTReady`, адреса основного скрипта, жодних чужих доменів. */
export function isValidYtLoader(text: string): boolean {
  if (text.length < 200 || new TextEncoder().encode(text).byteLength > YT_MAX_BYTES) return false;
  if (!text.includes('onYTReady')) return false;
  if (!YT_WIDGET_URL_RE.test(text)) return false;
  for (const m of text.matchAll(ANY_URL_RE)) if (m[1] !== 'www.youtube.com') return false;
  return true;
}

function jsResponse(body: string, source: 'cache' | 'live' | 'last-good', head: boolean): Response {
  return new Response(head ? null : body, {
    status: 200,
    headers: {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': `public, max-age=${BROWSER_MAX_AGE_S}`,
      'X-Content-Type-Options': 'nosniff',
      'X-T2F-YT-Loader': source,
    },
  });
}

function stored(body: string, ttl: number): Response {
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': `public, max-age=${ttl}` },
  });
}

/** Новий мінімальний запит: жодного заголовка, cookie чи IP відвідувача; редиректи (сторінка згоди) — не наш файл. */
async function fetchUpstream(deps: YtLoaderDeps): Promise<string | null> {
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      ctrl.abort();
      resolve(null);
    }, YT_FETCH_TIMEOUT_MS);
  });
  const attempt = (async () => {
    try {
      const res = await deps.fetch(YT_UPSTREAM, {
        method: 'GET',
        headers: { Accept: '*/*' },
        redirect: 'manual',
        signal: ctrl.signal,
      });
      if (res.status !== 200) {
        await res.body?.cancel().catch(() => undefined);
        return null;
      }
      const text = await res.text();
      return isValidYtLoader(text) ? text : null;
    } catch {
      return null;
    }
  })();
  try {
    return await Promise.race([attempt, expired]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function serveYtLoader(req: Request, deps: YtLoaderDeps): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' } });
  }
  const head = req.method === 'HEAD';
  const origin = new URL(req.url).origin;
  const freshKey = new Request(origin + YT_CACHE_PATHS.fresh);
  const lastGoodKey = new Request(origin + YT_CACHE_PATHS.lastGood);
  const { cache } = deps;
  const later = (work: Promise<unknown>) => {
    const safe = work.catch(() => undefined);
    if (deps.waitUntil) deps.waitUntil(safe);
  };

  const hit = cache ? await cache.match(freshKey).catch(() => undefined) : undefined;
  if (hit) {
    const text = await hit.text();
    if (isValidYtLoader(text)) return jsResponse(text, 'cache', head);
  }

  const live = await fetchUpstream(deps);
  if (live) {
    if (cache) {
      later(cache.put(freshKey, stored(live, YT_FRESH_TTL_S)));
      later(cache.put(lastGoodKey, stored(live, YT_LAST_GOOD_TTL_S)));
    }
    return jsResponse(live, 'live', head);
  }

  const good = cache ? await cache.match(lastGoodKey).catch(() => undefined) : undefined;
  if (good) {
    const text = await good.text();
    if (isValidYtLoader(text)) {
      if (cache) later(cache.put(freshKey, stored(text, YT_STALE_RETRY_TTL_S)));
      return jsResponse(text, 'last-good', head);
    }
  }
  return new Response(head ? null : '/* YouTube loader unavailable */', {
    status: 503,
    headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '60' },
  });
}

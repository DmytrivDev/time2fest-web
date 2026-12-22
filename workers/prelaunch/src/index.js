// Передстартовий сайт time2fest.com: статика з out-prelaunch віддається без цього коду (assets-only).
// Код запускається лише для шляхів run_worker_first у wrangler.json:
//   1) /media/hero/* — відео банера: Workers Static Assets на Range віддають 200 з цілим файлом, без Content-Range
//      (developers.cloudflare.com/workers/static-assets/billing-and-limitations/#range-requests); Safari без 206 відео
//      не грає. Тут — один діапазон bytes=a-b / a- / -n → 206 з Content-Range; без Range — 200 з Accept-Ranges.
//      Кеш — як у `_headers` для /media/* (доба): `_headers` на відповіді коду не діє.
//   2) /<мова?>/ambassadors/list/<будь-що> → 410 «сторінку прибрано» (рішення власника, docs/site/prelaunch-edge.md п. 1);
//      /<мова?>/ambassadors/list/ → 301 на головну мови (як `_redirects` для /ambassadors/list).
//   3) /api, /api/* — проксі на сервер `env.ORIGIN_URL` спільною функцією краю (`workers/edge/src/proxy.ts`):
//      тіло (зокрема вебхук Creem з `creem-signature`) іде потоком без читання, відповідь сервера — без змін;
//      заголовки краю `x-t2f-edge` (секрет `T2F_EDGE_SECRET`), `x-t2f-client`, `x-t2f-edge-now` — як на краю.
//      Без `ORIGIN_URL` чи секрету — 503 `ApiError` `unavailable` (SPEC-17 AC-56, EC-15); `/api` і WebSocket — 404.
//      Решта — та сама маршрутизація, що й на краю (`handle()` з `workers/edge/src/handler.ts`, як `production`):
//      `/api/time` — годинник краю, публічні адреси (`PUBLIC_ROUTES`) — кеш краю, лише потім проксі (S17-10).
//   4) /calendar/<uid>.ics?… — подія для «Календаря» на iPhone (передстарт 1.8, `calendar.ts`).
//   5) /<мова?>/s/<id> — чужий графік за коротким посиланням (2026-12-18, `shareRoute.js`): HTML сторінки /<мова?>/s/.
//   6) POST /api/step — знеособлений лічильник воронки реклами (`funnel.ts`, 2026-12-22): лише тут, на сервер не йде.
//   7) /<мова?>/pass/ — вимикач першого екрана подарунка (KV `gift-hero`, `workers/edge/src/giftHero.ts`, 2026-12-22).
// На будь-якому хості, крім time2fest.com, додає X-Robots-Tag: noindex (технічна адреса *.workers.dev).
import { handle } from '../../edge/src/handler';
import { defaultCache } from '../../edge/src/publicCache';
import { isPassPage, passPage } from '../../edge/src/giftHero';
import { notFound, unavailable } from '../../edge/src/responses';
import { calendar } from './calendar';
import { shareRoute } from './shareRoute';
import { FUNNEL_PATH, funnel } from './funnel';

const MAIN_HOST = 'time2fest.com';
const LOCALES = ['uk', 'es', 'fr'];
const MEDIA_CACHE = 'public, max-age=86400';

/** @param {URL} url @param {Headers} headers */
function robots(url, headers) {
  if (url.hostname !== MAIN_HOST) headers.set('X-Robots-Tag', 'noindex');
  return headers;
}

/**
 * @param {Request} request
 * @param {{ ASSETS: { fetch(req: Request): Promise<Response> } }} env
 * @param {URL} url
 */
async function media(request, env, url) {
  const asset = await env.ASSETS.fetch(new Request(url.toString(), { method: 'GET' }));
  if (asset.status !== 200) return asset;
  const headers = robots(url, new Headers(asset.headers));
  headers.set('Cache-Control', MEDIA_CACHE);
  headers.set('Accept-Ranges', 'bytes');
  headers.delete('Content-Encoding');
  const range = request.headers.get('Range');
  const m = range && range.trim().match(/^bytes=(\d*)-(\d*)$/);
  if (!m || (m[1] === '' && m[2] === '')) {
    if (request.method === 'HEAD') return new Response(null, { status: 200, headers });
    return new Response(asset.body, { status: 200, headers });
  }
  const buf = await asset.arrayBuffer();
  const size = buf.byteLength;
  let start;
  let end;
  if (m[1] === '') {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) {
    headers.set('Content-Range', `bytes */${size}`);
    headers.set('Content-Length', '0');
    return new Response(null, { status: 416, headers });
  }
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(end - start + 1));
  const body = request.method === 'HEAD' ? null : buf.slice(start, end + 1);
  return new Response(body, { status: 206, headers });
}

/**
 * `/api` і `/api/*`: лише сервер, ніколи статика.
 * @param {Request} request
 * @param {{ ASSETS: { fetch(req: Request): Promise<Response> }, ORIGIN_URL?: string, T2F_EDGE_SECRET?: string }} env
 * @param {string} pathname
 * @param {{ waitUntil(work: Promise<unknown>): void } | undefined} ctx
 * @returns {Promise<Response>}
 */
async function api(request, env, pathname, ctx) {
  if (pathname === '/api' || request.headers.get('upgrade')?.toLowerCase() === 'websocket') return notFound();
  // Без сервера чи секрету — нічого не пересилаємо (fail closed): форма показує «Оплата тимчасово недоступна».
  if (!env.ORIGIN_URL || !env.T2F_EDGE_SECRET) return unavailable();
  const cf = /** @type {{ cf?: { country?: string } }} */ (/** @type {unknown} */ (request)).cf;
  // Кеш краю є лише в середовищі Cloudflare (у тестах Node його немає — публічні адреси йдуть без кешу).
  const cache = /** @type {{ caches?: unknown }} */ (globalThis).caches === undefined ? undefined : defaultCache();
  return handle(request, { ASSETS: env.ASSETS, ORIGIN_URL: env.ORIGIN_URL, T2F_EDGE_SECRET: env.T2F_EDGE_SECRET, EDGE_ENV: 'production' }, {
    fetch: (input, init) => fetch(input, init),
    now: Date.now,
    cf,
    ...(cache !== undefined ? { cache } : {}),
    ...(ctx !== undefined ? { waitUntil: (p) => ctx.waitUntil(p) } : {}),
  });
}

export default {
  /**
   * @param {Request} request
   * @param {{ ASSETS: { fetch(req: Request): Promise<Response> }, ORIGIN_URL?: string, T2F_EDGE_SECRET?: string, FUNNEL?: import('./funnel').FunnelDataset, SITE_STATE?: import('../../edge/src/giftHero').FlagKv }} env
   * @param {{ waitUntil(work: Promise<unknown>): void }} [ctx]
   * @returns {Promise<Response>}
   */
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === FUNNEL_PATH) return funnel(request, env, url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return api(request, env, url.pathname, ctx);
    if (isPassPage(request, url)) return passPage(request, env.SITE_STATE, (r) => env.ASSETS.fetch(r));
    if (url.pathname.startsWith('/media/hero/')) return media(request, env, url);
    if (url.pathname.startsWith('/calendar/')) return calendar(request, url);
    const shared = shareRoute(request, env, url);
    if (shared) return shared;
    const m = url.pathname.match(/^\/(?:(uk|es|fr|en)\/)?ambassadors\/list\/(.*)$/);
    if (!m) return env.ASSETS.fetch(request);
    const lang = m[1] && LOCALES.includes(m[1]) ? m[1] : '';
    const home = lang ? `/${lang}/` : '/';
    const headers = robots(url, new Headers({ 'Cache-Control': 'public, max-age=3600' }));
    if (m[2] === '') {
      headers.set('Location', home);
      return new Response(null, { status: 301, headers });
    }
    headers.set('Content-Type', 'text/html; charset=utf-8');
    const body =
      '<!doctype html><html><head><meta charset="utf-8"><meta name="robots" content="noindex">' +
      '<title>410 — Time2Fest</title></head><body><p>This page has been removed. ' +
      `<a href="${home}">Time2Fest</a></p></body></html>`;
    return new Response(request.method === 'HEAD' ? null : body, { status: 410, headers });
  },
};

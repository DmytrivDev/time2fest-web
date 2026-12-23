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
//   6) POST /api/step — знеособлений лічильник воронки реклами (`workers/edge/src/funnel.ts`, 2026-12-22): лише тут, на сервер не йде.
//   7) /<мова?>/pass/ — вимикач першого екрана подарунка (KV `gift-hero`, `workers/edge/src/giftHero.ts`, 2026-12-22).
// На будь-якому хості, крім time2fest.com, додає X-Robots-Tag: noindex (технічна адреса *.workers.dev).
import { handle } from '../../edge/src/handler';
import { defaultCache } from '../../edge/src/publicCache';
import { isPassPage, passPage } from '../../edge/src/giftHero';
import { prelaunchRoutes } from '../../edge/src/prelaunchRoutes';
import { notFound, unavailable } from '../../edge/src/responses';
import { applyRobots } from '../../edge/src/robots';
import { FUNNEL_PATH, funnel } from '../../edge/src/funnel';

// Уся логіка пунктів 1, 2, 4, 5 живе в `workers/edge/src` (SPEC-22b M1): один код для обох Worker-ів.
// Тут лишається лише `/api` (власна обгортка з ORIGIN_URL) і noindex поза головним хостом.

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
   * @param {{ ASSETS: { fetch(req: Request): Promise<Response> }, ORIGIN_URL?: string, T2F_EDGE_SECRET?: string, FUNNEL?: import('../../edge/src/funnel').FunnelDataset, SITE_STATE?: import('../../edge/src/giftHero').FlagKv }} env
   * @param {{ waitUntil(work: Promise<unknown>): void }} [ctx]
   * @returns {Promise<Response>}
   */
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === FUNNEL_PATH) return funnel(request, env, url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return api(request, env, url.pathname, ctx);
    if (isPassPage(request, url)) return passPage(request, env.SITE_STATE, (r) => env.ASSETS.fetch(r));
    const routed = prelaunchRoutes(request, env, url);
    if (routed) return applyRobots(await routed, url, undefined);
    return env.ASSETS.fetch(request);
  },
};

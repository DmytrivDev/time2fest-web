// Worker entry. The only file that touches `request.cf` and the runtime globals.
import { isPassPage, passPage } from './giftHero';
import type { EdgeEnv } from './env';
import { FUNNEL_PATH, funnel } from './funnel';
import { handle } from './handler';
import { ENV_TITLE, runOriginCheck, sendTelegram } from './originCheck';
import { prelaunchRoutes } from './prelaunchRoutes';
import { optionalCache } from './publicCache';
import { hostSettings } from './hostConfig';
import { applyRobots, withNoindex } from './robots';
import { APPLY_PATH, isPurgeMinute, purgeApplications, streamerApply } from './streamerApply';
import { countShare, countVisit, isVisit } from './visits';
import { YT_LIVE_PATH, serveYtLoader } from './ytLoader';
import { WEATHER_PATH, refreshWeather, serveWeather, type WeatherKv } from './weather';
import { alertText } from './weatherHealth';
import { STATE_PATH, festNotFound, isFestPath, isStatefulPath, readSiteState, stateAssets, stateResponse } from './siteState';

/** The subset of the runtime's `ExecutionContext` the edge uses. */
interface EdgeContext {
  waitUntil(work: Promise<unknown>): void;
}

const isApi = (pathname: string): boolean => pathname === '/api' || pathname.startsWith('/api/');

export default {
  async fetch(req: Request, env: EdgeEnv, ctx: EdgeContext): Promise<Response> {
    const url = new URL(req.url);
    // Лічильник воронки реклами (перенесено з передстарту, 2026-12-22): обробляється тут, на сервер не йде.
    if (url.pathname === FUNNEL_PATH) return funnel(req, env, url, (step) => ctx.waitUntil(countShare(env, step)));
    // Заявка стримера (2026-12-26): приймає й зберігає край, на сервер не йде.
    if (url.pathname === APPLY_PATH) return streamerApply(req, env, url, Date.now());
    let pageEnv = env;
    // Налаштування хоста (один пакет на дзеркало й домен, 2026-12-22): vars env-а; `null` — env без `HOST_CLASS`.
    const host = hostSettings(env, url);
    // Стан сайту (2026-12-22): лише там, де прив'язано KV `SITE_STATE` (rehearsal, production); інде — як було.
    if (env.SITE_STATE) {
      if (url.pathname === STATE_PATH && (req.method === 'GET' || req.method === 'HEAD')) {
        return stateResponse(await readSiteState(env.SITE_STATE, Date.now()));
      }
      if (url.pathname === WEATHER_PATH) return serveWeather(req, env.SITE_STATE);
      if (isFestPath(url.pathname)) return applyRobots(festNotFound(), url, env.MAIN_HOST);
      if (!isApi(url.pathname)) {
        const { state } = isStatefulPath(url.pathname) ? await readSiteState(env.SITE_STATE, Date.now()) : { state: 'prefest' as const };
        pageEnv = { ...env, ASSETS: stateAssets(env.ASSETS, state, host) };
      }
    }
    const cache = optionalCache();
    const cf = (req as { cf?: { country?: string } }).cf;
    // Маршрути передстартового сайту (SPEC-22b): до статики; `/api` лишається за `handle`.
    const deps = {
      fetch: (input: string, init: RequestInit) => fetch(input, init),
      now: Date.now,
      cf,
      ...(cache ? { cache } : {}),
      waitUntil: (p: Promise<unknown>) => ctx.waitUntil(p),
    };
    // Свіжий завантажувач YouTube (2026-12-22): запасний шлях плеєра, коли копія `/yt/iframe_api.js` застаріла.
    const extra = isApi(url.pathname)
      ? null
      : url.pathname === YT_LIVE_PATH
        ? serveYtLoader(req, deps)
        : prelaunchRoutes(req, pageEnv, url, env.EDGE_ENV === 'test' ? 'test.time2fest.com' : env.MAIN_HOST);
    const res = extra
      ? await extra
      : isPassPage(req, url)
        ? await passPage(req, env.SITE_STATE, (r) => handle(r, pageEnv, deps)) // вимикач екрана подарунка
        : await handle(req, pageEnv, deps);
    // «Статистика» власника: відвідування рахується у фоні, відповідь його не чекає; збій лічильника її не змінює.
    if (env.STATS && isVisit(req, url, res)) ctx.waitUntil(countVisit(req, env));
    // Середовище `test` не змінюємо; в інших не головний хост (дзеркало, *.workers.dev) завжди noindex, як і хост, закритий
    // налаштуваннями (`SITE_INDEXABLE` не `1`).
    if (env.EDGE_ENV === 'test') return res;
    return host && !host.indexable ? withNoindex(res) : applyRobots(res, url, env.MAIN_HOST);
  },
  /** Cron Trigger (SPEC-22a AC-1): the external origin check; request handling above is untouched (AC-5). */
  scheduled(_event: unknown, env: EdgeEnv, ctx: EdgeContext): void {
    // Там, де є лічильник відвідувань, перевірку сервера роблять фонові запити відвідувачів (`visits.ts`, `carry`).
    if (!env.STATS)
      ctx.waitUntil(
        runOriginCheck(env, { fetch: (input, init) => fetch(input, init), now: Date.now, log: (line) => console.log(line) }).catch(() => {
          console.log('origin-check: failed');
        }),
      );
    const now = Date.now();
    if (isPurgeMinute(now)) {
      ctx.waitUntil(
        purgeApplications(env, now).then(
          (n) => (n > 0 ? console.log(`streamer-apply: purged ${n}`) : undefined),
          () => console.log('streamer-apply: purge failed'),
        ),
      );
    }
    // Погода на сценах: лише там, де є KV сайту (дзеркало й домен).
    if (env.SITE_STATE) {
      const deps = { fetch: (input: string, init: RequestInit) => fetch(input, init), now: Date.now, log: (line: string) => console.log(line) };
      const { T2F_TELEGRAM_BOT_TOKEN: token, T2F_TELEGRAM_CHAT_ID: chat } = env;
      ctx.waitUntil(
        refreshWeather(env.SITE_STATE as WeatherKv, {
          ...deps,
          backupKey: env.T2F_WEATHER_BACKUP_KEY,
          // Без Telegram (тестовий сайт) тривогу вважаємо доставленою: повторювати нікому.
          alert: async (kind, x) => env.T2F_ALARMS === 'off' || !token || !chat || sendTelegram(token, chat, alertText(kind, { ...x, env: ENV_TITLE[env.EDGE_ENV] }), deps),
        }).catch(() => {
          console.log('weather: failed');
        }),
      );
    }
  },
};

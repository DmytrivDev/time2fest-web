// Worker entry. The only file that touches `request.cf` and the runtime globals.
import type { EdgeEnv } from './env';
import { FUNNEL_PATH, funnel } from './funnel';
import { handle } from './handler';
import { runOriginCheck } from './originCheck';
import { prelaunchRoutes } from './prelaunchRoutes';
import { optionalCache } from './publicCache';
import { applyRobots } from './robots';

/** The subset of the runtime's `ExecutionContext` the edge uses. */
interface EdgeContext {
  waitUntil(work: Promise<unknown>): void;
}

export default {
  async fetch(req: Request, env: EdgeEnv, ctx: EdgeContext): Promise<Response> {
    const url = new URL(req.url);
    // Лічильник воронки реклами (перенесено з передстарту, 2026-12-22): обробляється тут, на сервер не йде.
    if (url.pathname === FUNNEL_PATH) return funnel(req, env, url);
    const cache = optionalCache();
    const cf = (req as { cf?: { country?: string } }).cf;
    // Маршрути передстартового сайту (SPEC-22b): до статики; `/api` лишається за `handle`.
    const extra = url.pathname === '/api' || url.pathname.startsWith('/api/') ? null : prelaunchRoutes(req, env, url, env.EDGE_ENV === 'test' ? 'test.time2fest.com' : env.MAIN_HOST);
    const res = extra
      ? await extra
      : await handle(req, env, {
          fetch: (input, init) => fetch(input, init),
          now: Date.now,
          cf,
          ...(cache ? { cache } : {}),
          waitUntil: (p) => ctx.waitUntil(p),
        });
    // Середовище `test` не змінюємо; в інших не головний хост (дзеркало, *.workers.dev) завжди noindex.
    return env.EDGE_ENV === 'test' ? res : applyRobots(res, url, env.MAIN_HOST);
  },
  /** Cron Trigger (SPEC-22a AC-1): the external origin check; request handling above is untouched (AC-5). */
  scheduled(_event: unknown, env: EdgeEnv, ctx: EdgeContext): void {
    ctx.waitUntil(
      runOriginCheck(env, { fetch: (input, init) => fetch(input, init), now: Date.now, log: (line) => console.log(line) }).catch(() => {
        console.log('origin-check: failed');
      }),
    );
  },
};

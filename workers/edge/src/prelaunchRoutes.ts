// Маршрути передстартового сайту (раніше окремий Worker `t2f-prelaunch`): медіа банера, календар, чужий графік, запрошення стрімера,
// застарілі адреси амбасадорів. Виконуються ДО статики; `/api` тут не обробляється.
import { calendar } from './calendar';
import { legacyAmbassadors } from './legacy';
import { media } from './media';
import { isNoindexHost } from './robots';
import { shareRoute } from './shareRoute';
import { streamerRoute } from './streamerRoute';

/** Відповідь для адрес цієї групи або `null` (тоді далі — звичайна маршрутизація / ASSETS). */
export function prelaunchRoutes(
  request: Request,
  env: { ASSETS: { fetch(req: Request): Promise<Response> } },
  url: URL,
  mainHost?: string,
): Promise<Response> | Response | null {
  // Дзеркало й технічні адреси: статика поза run_worker_first не проходить через Worker і не має X-Robots-Tag,
  // тому robots.txt на чужому хості закриває весь сайт; на головному — файл зі збірки.
  if (url.pathname === '/robots.txt' && isNoindexHost(url, mainHost)) {
    return new Response('User-agent: *\nDisallow: /\n', {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
    });
  }
  if (url.pathname.startsWith('/media/hero/')) return media(request, env, url);
  if (url.pathname.startsWith('/calendar/')) return calendar(request, url);
  const shared = shareRoute(request, env, url);
  if (shared) return shared;
  const invited = streamerRoute(request, env, url);
  if (invited) return invited;
  return legacyAmbassadors(request, url);
}

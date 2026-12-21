// Маршрути передстартового сайту (раніше окремий Worker `t2f-prelaunch`): медіа банера, календар, чужий графік,
// застарілі адреси амбасадорів. Виконуються ДО статики; `/api` тут не обробляється.
import { calendar } from './calendar';
import { legacyAmbassadors } from './legacy';
import { media } from './media';
import { shareRoute } from './shareRoute';

/** Відповідь для адрес цієї групи або `null` (тоді далі — звичайна маршрутизація / ASSETS). */
export function prelaunchRoutes(
  request: Request,
  env: { ASSETS: { fetch(req: Request): Promise<Response> } },
  url: URL,
): Promise<Response> | Response | null {
  if (url.pathname.startsWith('/media/hero/')) return media(request, env, url);
  if (url.pathname.startsWith('/calendar/')) return calendar(request, url);
  const shared = shareRoute(request, env, url);
  if (shared) return shared;
  return legacyAmbassadors(request, url);
}

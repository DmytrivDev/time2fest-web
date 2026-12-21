// /<мова?>/ambassadors/list/<будь-що> → 410 «сторінку прибрано» (рішення власника, docs/site/prelaunch-edge.md п. 1);
// /<мова?>/ambassadors/list/ → 301 на головну мови (як `_redirects` для /ambassadors/list).
const LOCALES = ['uk', 'es', 'fr'];

/** Відповідь для застарілої адреси амбасадорів або `null`, якщо шлях не з цієї групи. */
export function legacyAmbassadors(request: Request, url: URL): Response | null {
  const m = url.pathname.match(/^\/(?:(uk|es|fr|en)\/)?ambassadors\/list\/(.*)$/);
  if (!m) return null;
  const lang = m[1] && LOCALES.includes(m[1]) ? m[1] : '';
  const home = lang ? `/${lang}/` : '/';
  const headers = new Headers({ 'Cache-Control': 'public, max-age=3600' });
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
}

// «Поділитися маршрутом» (рішення власника 2026-12-18): коротке посилання /<мова?>/s/<id> на чужий графік.
// Статичний експорт має одну сторінку /<мова?>/s/ — вона сама читає id з адреси й питає API. Тут віддаємо її HTML
// з кодом 200 за будь-яким id правильної форми (адреса в рядку браузера не змінюється); інше — 404-сторінка статики.
// Сторінка закрита для пошуковиків (`X-Robots-Tag: noindex`), кеш короткий: HTML однаковий для всіх id.

const SHARE_PATH = /^\/(?:(uk|es|fr)\/)?s\/([A-Za-z0-9]{8,12})\/?$/;

export function sharePage(pathname: string): { page: string } | null {
  const m = pathname.match(SHARE_PATH);
  if (!m) return null;
  return { page: `${m[1] ? `/${m[1]}` : ''}/s/` };
}

export function shareRoute(request: Request, env: { ASSETS: { fetch(req: Request): Promise<Response> } }, url: URL): Promise<Response> | null {
  const hit = sharePage(url.pathname);
  if (!hit) return null;
  return env.ASSETS.fetch(new Request(new URL(hit.page, url).toString(), { method: request.method === 'HEAD' ? 'HEAD' : 'GET' })).then((res) => {
    const headers = new Headers(res.headers);
    headers.set('X-Robots-Tag', 'noindex');
    headers.set('Cache-Control', 'public, max-age=300');
    return new Response(request.method === 'HEAD' ? null : res.body, { status: res.status, headers });
  });
}

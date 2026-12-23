// Запрошення стрімера (SPEC-27 [С7], AC-11, AC-16): /<мова?>/streamer/<код>. Статичний експорт має одну сторінку
// /<мова?>/streamer/ — вона сама читає код з адреси й питає API. Тут віддаємо її HTML за будь-яким кодом схожої форми в
// будь-якому регістрі: про незнайомий чи помилковий код каже сама сторінка (одна відповідь, AC-12). ASSETS приходить
// уже зі станом сайту (`stateAssets`), тому `prefest` і `festive` дістають кожен свою сторінку; кеш лишається її власний.
// Завжди `noindex`. Код у журнали не потрапляє: тут нічого не пишеться.

const STREAMER_PATH = /^\/(?:(uk|es|fr)\/)?streamer\/([A-Za-z0-9]{4,16})\/?$/;

export function streamerPage(pathname: string): string | null {
  const m = STREAMER_PATH.exec(pathname);
  return m === null ? null : `${m[1] ? `/${m[1]}` : ''}/streamer/`;
}

export function streamerRoute(request: Request, env: { ASSETS: { fetch(req: Request): Promise<Response> } }, url: URL): Promise<Response> | null {
  const page = streamerPage(url.pathname);
  if (page === null || (request.method !== 'GET' && request.method !== 'HEAD')) return null;
  return env.ASSETS.fetch(new Request(new URL(page, url).toString(), { method: request.method })).then((res) => {
    const headers = new Headers(res.headers);
    headers.set('X-Robots-Tag', 'noindex');
    return new Response(request.method === 'HEAD' ? null : res.body, { status: res.status, headers });
  });
}

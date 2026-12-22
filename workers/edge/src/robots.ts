// X-Robots-Tag: noindex на кожній відповіді з хоста, що не є головним (технічні адреси *.workers.dev, дзеркало rehearsal).
export const DEFAULT_MAIN_HOST = 'time2fest.com';

/** Чи треба закрити відповідь від індексації: хост не точно головний. */
export function isNoindexHost(url: URL, mainHost: string | undefined): boolean {
  return url.hostname !== (mainHost || DEFAULT_MAIN_HOST);
}

/** Копія відповіді з `X-Robots-Tag: noindex` (заголовки відповіді ASSETS незмінні, тому нова відповідь). */
export function withNoindex(res: Response): Response {
  // `webSocket` є лише в типах workers; тести перевіряються з типами node — тому звуження, як `request.cf` в index.ts.
  if (res.status === 101 || (res as { webSocket?: unknown }).webSocket) return res;
  const headers = new Headers(res.headers);
  headers.set('X-Robots-Tag', 'noindex');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** Застосовує правило хоста до відповіді. */
export function applyRobots(res: Response, url: URL, mainHost: string | undefined): Response {
  return isNoindexHost(url, mainHost) ? withNoindex(res) : res;
}

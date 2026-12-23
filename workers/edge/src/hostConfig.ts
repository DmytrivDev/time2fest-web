// Налаштування хоста (2026-12-22): дзеркало `rehearsal.time2fest.com` і time2fest.com отримують ОДИН пакет статики з
// однаковими байтами. Різниця між хостами — лише тут, у Worker-і: vars у `wrangler.json` кожного env.
// - у `<head>` кожної HTML-сторінки — інлайн-скрипт `window.__T2F_HOST__ = {class, realtimeUrl, indexable}`
//   (сайт читає його в `lib/site/hostConfig.ts`: адреса realtime, клас хоста для годинника дзеркала);
// - хост, закритий від індексації: `<meta name="robots" content="noindex">` замість власних robots/googlebot сторінки
//   (заголовок `X-Robots-Tag: noindex` ставить `index.ts`).
// У Cloudflare — HTMLRewriter (потоком); там, де його немає (тести в Node), — те саме перетворення текстом.

import { isNoindexHost } from './robots';

export type HostClass = 'production' | 'rehearsal';

export interface HostSettings {
  hostClass: HostClass;
  realtimeUrl: string | null;
  indexable: boolean;
}

/** Vars Worker-а, з яких складаються налаштування (`wrangler.json`, env `rehearsal` і `production`). */
export interface HostVars {
  /** `production` | `rehearsal`; немає — сторінки йдуть без вставки (інші env). */
  HOST_CLASS?: string;
  /** Адреса Centrifugo для сторінок цього хоста (`wss://…`); немає — сайт без realtime. */
  REALTIME_URL?: string;
  /** `1` — хост відкритий пошуковикам (лише production); будь-що інше — noindex. */
  SITE_INDEXABLE?: string;
  MAIN_HOST?: string;
}

/** Те саме ім'я, що `HOST_GLOBAL` у `lib/site/hostConfig.ts`. */
export const HOST_GLOBAL = '__T2F_HOST__';
export const NOINDEX_META = '<meta name="robots" content="noindex">';

/**
 * Налаштування для запиту або `null` (env без `HOST_CLASS`: сторінки як є). Відкритий лише головний хост з
 * `SITE_INDEXABLE=1`: технічні адреси (*.workers.dev) того самого Worker-а — закриті.
 */
export function hostSettings(env: HostVars, url: URL): HostSettings | null {
  const hostClass = env.HOST_CLASS === 'production' || env.HOST_CLASS === 'rehearsal' ? env.HOST_CLASS : null;
  if (!hostClass) return null;
  const rt = env.REALTIME_URL?.trim() ?? '';
  return {
    hostClass,
    realtimeUrl: /^wss:\/\/[^\s"'<>]+$/.test(rt) ? rt : null,
    indexable: env.SITE_INDEXABLE === '1' && !isNoindexHost(url, env.MAIN_HOST),
  };
}

/** Текст інлайн-скрипта; `<` екрановано, щоб значення не закрило `<script>`. */
export function hostScript(host: HostSettings): string {
  const json = JSON.stringify({ class: host.hostClass, realtimeUrl: host.realtimeUrl, indexable: host.indexable }).replace(/</g, '\\u003c');
  return `<script>window.${HOST_GLOBAL}=${json}</script>`;
}

/** Те, що вставляється першим у `<head>`. */
export function headInsert(host: HostSettings): string {
  return (host.indexable ? '' : NOINDEX_META) + hostScript(host);
}

const ROBOTS_META = /<meta\b[^>]*\bname\s*=\s*["']?(?:robots|googlebot)["']?[^>]*>/gi;
const HEAD_OPEN = /<head\b[^>]*>/i;

/** Перетворення текстом (без HTMLRewriter): те саме, що робить `rewriteWithHtmlRewriter`. */
export function rewriteHtmlText(html: string, host: HostSettings): string {
  let out = host.indexable ? html : html.replace(ROBOTS_META, '');
  const m = HEAD_OPEN.exec(out);
  if (!m) return out;
  const at = m.index + m[0].length;
  out = out.slice(0, at) + headInsert(host) + out.slice(at);
  return out;
}

/** Мінімальний тип HTMLRewriter (у Node-тестах типів workers немає). */
interface RewriterElement {
  prepend(content: string, options?: { html?: boolean }): unknown;
  remove(): unknown;
}
interface RewriterLike {
  on(selector: string, handlers: { element(el: RewriterElement): void }): RewriterLike;
  transform(res: Response): Response;
}
type RewriterCtor = new () => RewriterLike;

/** HTML-відповідь з налаштуваннями хоста. `Rewriter` — для тестів; типово — глобальний HTMLRewriter, якщо він є. */
export async function injectHost(
  res: Response,
  host: HostSettings,
  Rewriter: RewriterCtor | undefined = (globalThis as { HTMLRewriter?: RewriterCtor }).HTMLRewriter,
): Promise<Response> {
  if (!res.body || res.status === 204 || res.status === 304) return res;
  const headers = new Headers(res.headers);
  headers.delete('content-length');
  // Байти тіла змінюються: ETag ASSETS більше не відповідає їм.
  headers.delete('etag');
  const plain = new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  if (Rewriter) {
    let r = new Rewriter();
    if (!host.indexable) r = r.on('meta[name="robots"], meta[name="googlebot"]', { element: (el) => void el.remove() });
    let done = false;
    r = r.on('head', {
      element: (el) => {
        if (done) return;
        done = true;
        el.prepend(headInsert(host), { html: true });
      },
    });
    return r.transform(plain);
  }
  const text = await plain.text();
  return new Response(rewriteHtmlText(text, host), { status: res.status, statusText: res.statusText, headers });
}

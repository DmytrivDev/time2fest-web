// Стан сайту (рішення власника 2026-12-22): один пакет статики тримає обидва стани — `prefest` (передстарт, як зараз)
// і `festive` (той самий сайт плюс живі функції). Стан лежить у Workers KV (`SITE_STATE`, ключ `state`) і змінюється ОДНІЄЮ
// командою (infra/cloudflare/site-state.md) — без нової версії Worker-а. Часом стан не перемикається ніколи.
//
// Сторінки святкового стану лежать у пакеті під прихованим префіксом `/__fest/<той самий шлях>`
// (scripts/site/package-states.mjs). У стані `festive` Worker віддає їх замість звичайних; інше — звичайна статика.

import { injectHost, type HostSettings } from './hostConfig';

/** Значення стану. */
export type SiteState = 'prefest' | 'festive';

/** Прихований префікс сторінок святкового стану в пакеті; ззовні — завжди 404. */
export const FEST_PREFIX = '/__fest';
/** Ключ стану в KV. */
export const STATE_KEY = 'state';
/** Скільки секунд KV тримає прочитане значення в кеші свого вузла (мінімум KV — 30). */
export const KV_CACHE_TTL = 60;
/** Скільки мілісекунд ізолят не перечитує KV (зайві читання на кожну сторінку). */
export const MEMO_MS = 10_000;
/** Адреса, з якої відкриті вкладки дізнаються стан (`components/site/StateWatcher.tsx`). */
export const STATE_PATH = '/api/state';
/** Посвідчення пакета (`scripts/site/package-id.mjs`): звичайний файл пакета, але завжди `no-store`. */
export const PACKAGE_ID_PATH = '/package-id.json';

/** Підмножина прив'язки KV, яку читає край. */
export interface StateKv {
  get(key: string, options?: { cacheTtl?: number }): Promise<string | null>;
}

/** Підмножина прив'язки ASSETS. */
export interface AssetFetcher {
  fetch(req: Request): Promise<Response>;
}

export function isSiteState(v: unknown): v is SiteState {
  return v === 'prefest' || v === 'festive';
}

/** Пам'ять ізоляту: останнє прочитане значення й коли його прочитано. */
let lastKnown: SiteState | null = null;
/** Відповідь, яку ізолят повторює без KV протягом `MEMO_MS`. */
let memo: SiteState | null = null;
let readAt = 0;

/** Лише для тестів: забути пам'ять ізоляту. */
export function resetSiteStateMemory(): void {
  lastKnown = null;
  memo = null;
  readAt = 0;
}

/**
 * Стан для запиту. `known: false` — KV не прочитано (помилка чи неправильне значення) і останнього відомого немає:
 * сторінки тоді йдуть як `prefest`, а `/api/state` відповідає 503, щоб відкрита вкладка лишилася, де є.
 * Ключа немає — останній відомий, інакше `prefest` (лише явна команда ставить `festive`). Без прив'язки — `prefest`.
 */
export async function readSiteState(
  kv: StateKv | undefined,
  now: number,
): Promise<{ state: SiteState; known: boolean }> {
  if (!kv) return { state: 'prefest', known: true };
  if (memo && now - readAt < MEMO_MS) return { state: memo, known: true };
  try {
    // Новий ізолят ще нічого не пам'ятає: одна помилка KV показала б святковому гостю передсвяткову сторінку - читаємо ще раз.
    const read = () => kv.get(STATE_KEY, { cacheTtl: KV_CACHE_TTL });
    const raw = await read().catch((e: unknown) => {
      if (lastKnown) throw e;
      return read();
    });
    if (raw === null) {
      memo = lastKnown ?? 'prefest';
      readAt = now;
      return { state: memo, known: true };
    }
    const value = raw.trim();
    if (!isSiteState(value)) return lastKnown ? { state: lastKnown, known: true } : { state: 'prefest', known: false };
    lastKnown = value;
    memo = value;
    readAt = now;
    return { state: value, known: true };
  } catch {
    return lastKnown ? { state: lastKnown, known: true } : { state: 'prefest', known: false };
  }
}

/** `GET /api/state`: відповідь самого краю, без сервера. */
export function stateResponse(result: { state: SiteState; known: boolean }): Response {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex',
  };
  if (!result.known) {
    return new Response('{"ok":false,"error":{"code":"unavailable","retryAfterMs":60000}}', { status: 503, headers });
  }
  return new Response(JSON.stringify({ state: result.state }), { status: 200, headers });
}

/** Прямий запит до прихованого префікса. */
export function isFestPath(pathname: string): boolean {
  return pathname === FEST_PREFIX || pathname.startsWith(`${FEST_PREFIX}/`);
}

/**
 * Шлях сторінки, що залежить від стану: HTML (`…/`, `….html`, шлях без розширення — його ASSETS доведе до `/`) і дані RSC
 * (`index.txt`, `__next.*.txt`). Решта (`/_next/static`, картинки, `robots.txt`) однакова для обох станів.
 */
export function isStatefulPath(pathname: string): boolean {
  if (isFestPath(pathname)) return false;
  if (pathname.endsWith('/') || pathname.endsWith('.html')) return true;
  const base = pathname.slice(pathname.lastIndexOf('/') + 1);
  if (base === 'index.txt' || (base.startsWith('__next.') && base.endsWith('.txt'))) return true;
  return !base.includes('.');
}

/** HTML чи дані RSC: такі відповіді браузер не тримає без перевірки, щоб не застрягнути в старому стані. */
function isPageResponse(res: Response, pathname: string): boolean {
  const type = res.headers.get('content-type') ?? '';
  if (type.includes('text/html') || type.includes('text/x-component')) return true;
  return isStatefulPath(pathname) && pathname.endsWith('.txt');
}

/** Відповідь з іншими заголовками (заголовки відповіді ASSETS незмінні). */
function withHeaders(res: Response, set: Record<string, string>): Response {
  if (res.status === 101) return res;
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(set)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/**
 * Останній крок кожної сторінки з краю: `Cache-Control: no-cache` для HTML і RSC; у HTML — налаштування хоста
 * (`hostConfig.ts`: `window.__T2F_HOST__`, noindex для закритого хоста), щоб пакет був однаковим для всіх хостів.
 * `/package-id.json` — `no-store`.
 */
export async function finalizePage(res: Response, pathname: string, host: HostSettings | null = null): Promise<Response> {
  if (pathname === PACKAGE_ID_PATH) return withHeaders(res, { 'Cache-Control': 'no-store' });
  if (!isPageResponse(res, pathname)) return res;
  const page = withHeaders(res, { 'Cache-Control': 'no-cache' });
  const type = page.headers.get('content-type') ?? '';
  return host && type.includes('text/html') ? injectHost(page, host) : page;
}

/** Шлях `Location` без прихованого префікса (переадресація ASSETS `/__fest/x` → `/__fest/x/`). */
function stripFestLocation(res: Response, base: URL): Response {
  const loc = res.headers.get('location');
  if (!loc) return res;
  const target = new URL(loc, base);
  if (!isFestPath(target.pathname)) return res;
  target.pathname = target.pathname.slice(FEST_PREFIX.length) || '/';
  const location = target.origin === base.origin ? target.pathname + target.search + target.hash : target.toString();
  return withHeaders(res, { Location: location });
}

/**
 * Запит до ASSETS з `redirect: 'manual'`. Прив'язка ASSETS — це `fetch` сервісу: запит з `redirect: 'follow'` (типовий для
 * `new Request(url)`) вона проводить через переадресацію сама і віддає 200 з чужим тілом під початковою адресою
 * (2026-12-22: `/country/australia/` у святковому стані показувала передстартовий Сідней). Переадресацію бачить браузер.
 */
function manual(req: Request, url: string = req.url): Request {
  const method = req.method.toUpperCase();
  // Запит з тілом лишається як є (вхідний запит Worker-а й так `manual`); сторінки — лише GET і HEAD.
  if (method !== 'GET' && method !== 'HEAD') return req;
  return new Request(url, { method, headers: req.headers, redirect: 'manual' });
}

/**
 * ASSETS з урахуванням стану. `prefest` — звичайна статика (HTML/RSC — з `no-cache`). `festive` для сторінкових шляхів:
 * спершу `/__fest<шлях>`; 2xx/304 — віддаємо; переадресація — без префікса в `Location`; 404 — звичайна статика
 * (сторінка лише передстарту, наприклад `/pricing/`), а якщо й там 404 — 404-сторінка святкового стану.
 */
export function stateAssets(assets: AssetFetcher, state: SiteState, host: HostSettings | null = null): AssetFetcher {
  return {
    async fetch(req: Request): Promise<Response> {
      const url = new URL(req.url);
      const method = req.method.toUpperCase();
      if (state !== 'festive' || (method !== 'GET' && method !== 'HEAD') || !isStatefulPath(url.pathname)) {
        return finalizePage(await assets.fetch(manual(req)), url.pathname, host);
      }
      const festUrl = new URL(url);
      festUrl.pathname = `${FEST_PREFIX}${url.pathname}`;
      const fest = await assets.fetch(manual(req, festUrl.toString()));
      if ((fest.status >= 200 && fest.status < 300) || fest.status === 304) return finalizePage(fest, url.pathname, host);
      if (fest.status >= 300 && fest.status < 400) return stripFestLocation(fest, url);
      const plain = await assets.fetch(manual(req));
      if (plain.status !== 404) {
        await fest.body?.cancel().catch(() => undefined);
        return finalizePage(plain, url.pathname, host);
      }
      await plain.body?.cancel().catch(() => undefined);
      return finalizePage(fest, url.pathname, host);
    },
  };
}

/** Відповідь на прямий запит до `/__fest/*`. */
export function festNotFound(): Response {
  return new Response('Not found\n', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
}

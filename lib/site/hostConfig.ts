/**
 * Налаштування хоста в рантаймі (2026-12-22): дзеркало `rehearsal.time2fest.com` і time2fest.com отримують ОДИН пакет
 * статики (однакові байти), а різниця між ними приходить від Worker-а краю. Він дописує в `<head>` кожної HTML-сторінки
 * інлайн-скрипт `window.__T2F_HOST__ = {...}` (`workers/edge/src/hostConfig.ts`; значення — vars Worker-а у
 * `workers/edge/wrangler.json` для кожного env).
 *
 * Сторінка без Worker-а (локальний перегляд, тести, `out/` з диска) — запасний варіант: клас хоста невідомий, realtime
 * немає (крім збірок, що мають адресу realtime літералом — інтеграційна для e2e), сторінка закрита від індексації.
 *
 * Чи є код realtime у пакеті взагалі, вирішує прапорець збірки `NEXT_PUBLIC_REALTIME` (AC-23/52/58): без нього
 * `import('./realtime')` — мертва гілка і `centrifuge` у пакет не потрапляє. Адреса — лише звідси, в рантаймі.
 */

/** Клас хоста: головний сайт чи дзеркало репетиції. */
export type HostClass = 'production' | 'rehearsal';

export interface HostConfig {
  /** `null` — сторінка прийшла не з Worker-а краю. */
  hostClass: HostClass | null;
  /** Адреса Centrifugo (`wss://…`) або `null` — без realtime. */
  realtimeUrl: string | null;
  /** Чи відкритий хост пошуковикам (лише time2fest.com). */
  indexable: boolean;
}

/** Ім'я глобальної змінної, яку ставить Worker. Те саме ім'я — у `workers/edge/src/hostConfig.ts`. */
export const HOST_GLOBAL = '__T2F_HOST__';

export const FALLBACK_HOST: HostConfig = { hostClass: null, realtimeUrl: null, indexable: false };

/** `wss://` (або `ws://` лише до локальної машини) — інакше адреса не приймається. */
export function isRealtimeUrl(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > 512) return false;
  try {
    const u = new URL(v);
    if (u.protocol === 'wss:') return true;
    return u.protocol === 'ws:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]');
  } catch {
    return false;
  }
}

/** Розбір значення, яке поставив Worker; будь-що інше — запасний варіант. */
export function parseHostConfig(raw: unknown): HostConfig {
  if (!raw || typeof raw !== 'object') return FALLBACK_HOST;
  const r = raw as Record<string, unknown>;
  const hostClass = r.class === 'production' || r.class === 'rehearsal' ? r.class : null;
  if (!hostClass) return FALLBACK_HOST;
  return { hostClass, realtimeUrl: isRealtimeUrl(r.realtimeUrl) ? r.realtimeUrl : null, indexable: r.indexable === true };
}

/** Налаштування хоста цієї сторінки. `win` — для тестів. */
export function hostConfig(win: unknown = typeof window === 'undefined' ? undefined : window): HostConfig {
  if (!win) return FALLBACK_HOST;
  return parseHostConfig((win as Record<string, unknown>)[HOST_GLOBAL]);
}

/**
 * Адреса realtime для транспорту: від хоста, інакше літерал збірки `NEXT_PUBLIC_REALTIME_URL` (інтеграційна збірка й e2e;
 * у пакеті для домену його немає), інакше `undefined` — транспорт не підключається (AC-52).
 */
export function realtimeUrl(win?: unknown): string | undefined {
  const fromHost = hostConfig(win ?? (typeof window === 'undefined' ? undefined : window)).realtimeUrl;
  if (fromHost) return fromHost;
  const built = process.env.NEXT_PUBLIC_REALTIME_URL;
  return built ? built : undefined;
}

/** Дзеркало репетиції: годинник веде сервер дзеркала, подія `clock` — негайна пересинхронізація (`lib/time/rehearsalClock.ts`). */
export function isRehearsalHost(win?: unknown): boolean {
  return hostConfig(win ?? (typeof window === 'undefined' ? undefined : window)).hostClass === 'rehearsal';
}

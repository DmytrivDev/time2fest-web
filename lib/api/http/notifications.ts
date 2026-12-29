/**
 * Адаптер `http` домену `notifications` (SPEC-19, AC-2, AC-8). Рецепт — `docs/backend/frontend-seam.md` §6.0 (як `passport.ts`):
 * `credentials: 'include'`, відповіді перевіряють безzod-охоронці `@time2fest/contracts` (`notificationsGuard`), помилки — `errorOf`.
 * - `list` — `GET /api/me/notifications` → `{items}`; `markRead` — `POST /api/me/notifications/read` (`{ids}` | `{all:true}`, `204`);
 *   `getSettings` / `updateSettings` — `GET` / `PATCH /api/me/notification-settings`. Без сесії сервер віддає порожній список і
 *   типові налаштування (AC-4, AC-5).
 * - `subscribe` — події `NotifEvent` особистого каналу `notif:<р>user#<суб’єкт>`: ім’я лише від сервера (`personalPrefix` →
 *   `notif:<р>user#`, як `ordersPrefixOf`), суб’єкта дає `GET /api/auth/get-session` (акаунт або гість). Конверт —
 *   `{type, id, data}`, де `data` = `NotifEvent`. Відновлення з’єднання — перечитування списку й налаштувань (`snapshot` + `settings`).
 * - Без транспорту (передстартова збірка забороняє `centrifug`, Spec clarification 2) — перечитування при підписці, при поверненні
 *   на вкладку (focus / visibility) і щохвилини, поки є слухач; цього досить для видимості, ≤3 с лише на повній збірці.
 * - `?v=` (`NOTIF_WIRE_VERSION`, SPEC-21b) просить у сервера сповіщення й перемикачі трансляцій; старіший сервер його не помічає,
 *   а перемикачі, яких він не знає, дістають типове значення (`notifSettingsFrom`).
 * - Подія, що прийшла, поки список читався, накладається на прочитане: відповідь могла бути зібрана до неї, і список без неї
 *   стирав щойно показане сповіщення (власник 2026-12-27: два штампи, а сповіщення одне). Щойно канал підписано, список
 *   читається ще раз: створене між першим читанням і підпискою не приходить подією. Один незрозумілий запис не відкидає всього списку.
 * - Остання дія людини перемагає: записи налаштувань ідуть по черзі (сервер бачить їх у тому ж порядку), а читання
 *   налаштувань (`getSettings`, перечитування) чекає, поки записи завершаться, і повторюється, якщо під час нього почався
 *   запис — інакше відповідь, запитана до перемикання, приходила пізніше й повертала перемикач назад.
 */
import { applyNotifEvent, isNotif, isNotifEvent, NOTIF_LIST_MAX, isNotifSettings, NOTIF_WIRE_VERSION, notifSettingsFrom, parseSession, type NotifReadBody } from '@time2fest/contracts';
import type { Notif, NotificationsService, NotifEvent, NotifSettings } from '../contracts/notifications';
import { fail, ok, type ApiResult } from '../result';
import { errorOf } from './errors';
import { sharedChannelNames, type ChannelNames } from './channelNames';
import type { ProfileFetch, ProfileFetchResponse } from './profile';
import type { RealtimeTransport } from './realtime/types';
import { siteFetch } from './siteFetch';

export const NOTIFICATIONS_URLS = {
  list: `/api/me/notifications?v=${NOTIF_WIRE_VERSION}`,
  read: '/api/me/notifications/read',
  settings: `/api/me/notification-settings?v=${NOTIF_WIRE_VERSION}`,
} as const;

/** Адреса читання сесії (суб’єкт для особистого каналу); та сама, що в адаптері входу, але без його модуля — див. `./errors`. */
const SESSION_READ_URL = '/api/auth/get-session';

/** Період перечитування без транспорту (мс). */
export const NOTIF_REFETCH_MS = 60_000;

type Method = 'GET' | 'POST' | 'PATCH';

export interface HttpNotificationsOptions {
  fetch?: ProfileFetch;
  /** Префікс адрес запитів; `''` (типово) — той самий origin. */
  baseUrl?: string;
  /** Транспорт чи його завантажувач; `null` — realtime немає (перечитування). */
  transport?: RealtimeTransport | (() => Promise<RealtimeTransport>) | null;
  /** Імена каналів від сервера; типово — спільні. */
  channels?: ChannelNames;
  /** Адреса сесії (суб’єкт для особистого каналу); типово — адреса входу. */
  sessionUrl?: string;
  /** Період перечитування без транспорту (мс). */
  refetchMs?: number;
}

/** `user:<р>#` → `notif:<р>user#`; інший вигляд — `null` (підписки немає). */
export function notifPrefixOf(personalPrefix: string): string | null {
  const m = /^user:(.*)#$/.exec(personalPrefix);
  return m ? `notif:${m[1]}user#` : null;
}

export function createHttpNotifications(options: HttpNotificationsOptions = {}): NotificationsService {
  const doFetch: ProfileFetch = options.fetch ?? ((input, init) => siteFetch(input, init));
  const base = options.baseUrl ?? '';
  const transportOpt = options.transport ?? null;
  const names = options.channels ?? sharedChannelNames();
  const sessionUrl = options.sessionUrl ?? SESSION_READ_URL;
  const refetchMs = options.refetchMs ?? NOTIF_REFETCH_MS;

  const listeners = new Set<(e: NotifEvent) => void>();
  let live: { stop(): void } | null = null;
  let transportPromise: Promise<RealtimeTransport | null> | undefined;

  function getTransport(): Promise<RealtimeTransport | null> {
    transportPromise ??= (async () => {
      if (!transportOpt) return null;
      return typeof transportOpt === 'function' ? transportOpt() : transportOpt;
    })().catch(() => null);
    return transportPromise;
  }

  async function send(url: string, method: Method, body: unknown): Promise<{ res: ProfileFetchResponse; json: unknown } | { error: ApiResult<never> }> {
    let res: ProfileFetchResponse;
    try {
      res = await doFetch(`${base}${url}`, {
        method,
        credentials: 'include',
        ...(method === 'GET' ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }),
      });
    } catch {
      return { error: fail('network') };
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      json = undefined;
    }
    return { res, json };
  }

  async function call<T>(url: string, method: Method, body: unknown, parse: (value: unknown) => T | null): Promise<ApiResult<T>> {
    const sent = await send(url, method, body);
    if ('error' in sent) return sent.error;
    const { res, json } = sent;
    const env = json as { ok?: unknown; value?: unknown } | null | undefined;
    if (!res.ok || !env || typeof env !== 'object' || env.ok !== true) return { ok: false, error: errorOf(json, res.status) };
    const value = parse(env.value);
    return value === null ? fail('unavailable', { message: `invalid ${url} response` }) : ok(value);
  }

  /** Відповідь без тіла (`204`): успіх — будь-який `2xx`; помилка — за тілом, якщо воно є. */
  async function callVoid(url: string, method: Method, body: unknown): Promise<ApiResult<void>> {
    const sent = await send(url, method, body);
    if ('error' in sent) return sent.error;
    const { res, json } = sent;
    return res.ok ? ok(undefined) : { ok: false, error: errorOf(json, res.status) };
  }

  const parseItems = (v: unknown): readonly Notif[] | null => {
    const items = (v as { items?: unknown } | null | undefined)?.items;
    if (!Array.isArray(items)) return null;
    const known = items.filter(isNotif) as Notif[];
    return known.length > 0 || items.length === 0 ? known.slice(0, NOTIF_LIST_MAX) : null;
  };
  const parseSettings = (v: unknown): NotifSettings | null => (isNotifSettings(v) ? notifSettingsFrom(v as NotifSettings) : null);

  /** Черга записів налаштувань і їхній лічильник: читання, що перетнулося із записом, — застаріле. */
  let writeChain: Promise<unknown> = Promise.resolve();
  let writesPending = 0;
  let writeGen = 0;
  /** Скільки разів повторити читання, яке весь час перетинається із записами (далі — `unavailable`, дані не чіпаємо). */
  const READ_TRIES = 5;

  function writeSettings(patch: Parameters<NotificationsService['updateSettings']>[0]): Promise<ApiResult<NotifSettings>> {
    writesPending += 1;
    writeGen += 1;
    const run = writeChain.then(() => call(NOTIFICATIONS_URLS.settings, 'PATCH', patch, parseSettings));
    writeChain = run.catch(() => undefined);
    return run.finally(() => {
      writesPending -= 1;
      writeGen += 1;
    });
  }

  async function readSettings(): Promise<ApiResult<NotifSettings>> {
    for (let i = 0; i < READ_TRIES; i += 1) {
      while (writesPending > 0) await writeChain;
      const gen = writeGen;
      const res = await call(NOTIFICATIONS_URLS.settings, 'GET', undefined, parseSettings);
      if (gen === writeGen && writesPending === 0) return res;
    }
    return fail('unavailable', { message: 'notification settings kept changing while reading' });
  }

  const emit = (e: NotifEvent) => {
    for (const l of [...listeners]) l(e);
  };

  /** Читання списку, що тривають: кожне збирає події, які прийшли тим часом. */
  const reading = new Set<NotifEvent[]>();
  async function readList(): Promise<ApiResult<readonly Notif[]>> {
    const during: NotifEvent[] = [];
    reading.add(during);
    try {
      const res = await call(NOTIFICATIONS_URLS.list, 'GET', undefined, parseItems);
      return res.ok ? ok(during.reduce(applyNotifEvent, res.value)) : res;
    } finally {
      reading.delete(during);
    }
  }

  async function subjectId(): Promise<string | null> {
    const r = await call(sessionUrl, 'GET', undefined, parseSession as (v: unknown) => { user?: { id: string } | null; guestId: string } | null);
    if (!r.ok || !r.value) return null;
    return r.value.user?.id ?? r.value.guestId;
  }

  function startLive(): { stop(): void } {
    let stopped = false;
    let channel = '';
    let off: (() => void) | undefined;
    let transport: RealtimeTransport | null = null;
    let prefix: string | null = null;
    let cancelNames: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    /** Перечитати список і налаштування → `snapshot` + `settings` (правда — у сервера). */
    const refetch = async () => {
      const [items, settings] = await Promise.all([readList(), readSettings()]);
      if (stopped) return;
      if (items.ok) emit({ type: 'snapshot', items: items.value });
      if (settings.ok) emit({ type: 'settings', settings: settings.value });
    };

    const attach = async () => {
      if (stopped || !transport || prefix === null) return;
      const id = await subjectId();
      if (stopped || !id) return;
      const next = `${prefix}${id}`;
      if (next === channel) return;
      off?.();
      channel = next;
      let heard = false;
      off = transport.subscribe(next, {
        onEvent: (envelope) => {
          const env = envelope as { data?: unknown } | null;
          const data = env && 'data' in env ? env.data : envelope;
          if (!isNotifEvent(data)) return;
          const e = data as NotifEvent;
          for (const during of reading) during.push(e);
          emit(e.type === 'settings' ? { ...e, settings: notifSettingsFrom(e.settings) } : e);
        },
        onSubscribed: () => {
          if (heard) return;
          heard = true;
          void readList().then((items) => {
            if (!stopped && channel === next && items.ok) emit({ type: 'snapshot', items: items.value });
          });
        },
        onResync: () => void refetch(),
      });
    };

    const schedule = () => {
      if (stopped || timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        void refetch();
        schedule();
      }, refetchMs);
    };

    const onVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void refetch();
      void attach(); // власник сесії міг змінитись (вхід) → інший канал
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', onVisible);
      document.addEventListener('visibilitychange', onVisible);
    }

    void refetch();
    void (async () => {
      transport = await getTransport();
      if (stopped) return;
      if (!transport) {
        schedule(); // realtime немає: щохвилини
        return;
      }
      cancelNames = names.whenKnown((c) => {
        prefix = notifPrefixOf(c.personalPrefix);
        void attach();
      });
    })();

    return {
      stop() {
        stopped = true;
        clearTimeout(timer);
        timer = undefined;
        cancelNames?.();
        off?.();
        off = undefined;
        if (typeof window !== 'undefined') {
          window.removeEventListener('focus', onVisible);
          document.removeEventListener('visibilitychange', onVisible);
        }
      },
    };
  }

  return {
    list: readList,
    subscribe(onEvent) {
      listeners.add(onEvent);
      live ??= startLive();
      return () => {
        if (!listeners.delete(onEvent) || listeners.size > 0) return;
        live?.stop();
        live = null;
      };
    },
    markRead(target) {
      const body: NotifReadBody = target === 'all' ? { all: true } : { ids: [...target.ids] };
      return callVoid(NOTIFICATIONS_URLS.read, 'POST', body);
    },
    getSettings: readSettings,
    updateSettings: writeSettings,
  };
}

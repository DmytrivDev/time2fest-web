/**
 * Адаптер `http` домену `site` (SPEC-08, AC-45 … AC-51, AC-58).
 * - `state()` — `GET /api/site/state` (публічна, кеш краю 10 с); тіло перевіряє `parseSiteState`, старіший знімок не
 *   перемагає новіший (`applySiteEvent`, AC-46/47).
 * - `subscribe()` — канал стану сайту з імені, яке дав сервер (`channels.siteState`, SPEC-16 AC-2; до того — лише
 *   перечитування; знімок без `channels` — жодної підписки, EC-18) (лише події `snapshot`, що проходять схему; `clock` і решту ігнорує, AC-45) і
 *   перечитування: кожні 15 с, поки realtime не `connected` чи його немає (AC-48), інакше кожні 30 с (AC-49);
 *   `onResync` — одразу (AC-50). Невдале перечитування лишає останній знімок (AC-51).
 * - Передстартова збірка (`NEXT_PUBLIC_PRELAUNCH=1`) — знімок збірки без таймерів; мережа — лише повторне читання (див. `prelaunchSite`). Знімок дає впорснутий
 *   `buildSnapshot` (`http/index.ts`): адаптер не читає `lib/data` сам.
 * Транспорт realtime вантажиться динамічно й лише коли `NEXT_PUBLIC_REALTIME_URL` задано під час збирання (AC-58).
 */
import { parseSiteState, type RealtimeEnvelope } from '@time2fest/contracts';
import { applySiteEvent, type SiteEvent, type SiteService, type SiteState } from '../contracts/site';
import { fail, ok, type ApiResult } from '../result';
import { sharedChannelNames, type ChannelNames } from './channelNames';
import type { ConnectionState, RealtimeTransport } from './realtime/types';
import { realtimeUrl } from '@/lib/site/hostConfig';

export const SITE_STATE_URL = '/api/site/state';
/** Перечитування, поки realtime не `connected` (AC-48). */
export const SITE_POLL_OFFLINE_MS = 15_000;
/** Перечитування за `connected` (AC-49). */
export const SITE_POLL_ONLINE_MS = 30_000;

export interface SiteFetchResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type SiteFetch = (input: string, init: { credentials: 'omit' }) => Promise<SiteFetchResponse>;

export interface SiteTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface HttpSiteOptions {
  fetch?: SiteFetch;
  /** `null` — realtime у збірці немає (лише перечитування). */
  loadTransport?: (() => Promise<RealtimeTransport>) | null;
  timers?: SiteTimers;
  /** Передстартова збірка: знімок збірки, без мережі. */
  prelaunch?: boolean;
  /** Постачальник знімка збірки (FR-EDGE-06 крок 5); обов'язковий для передстартової збірки. */
  buildSnapshot?: () => SiteState;
  /** Імена каналів від сервера (SPEC-16 AC-1); типово — спільні для сторінки. */
  channels?: ChannelNames;
}

/**
 * Прапорець збірки `NEXT_PUBLIC_REALTIME`: без нього гілка з `import()` мертва, і `centrifuge` у пакет не потрапляє (AC-58).
 * Адреса — в рантаймі від хоста (`lib/site/hostConfig.ts`); хост без неї — без realtime, лише перечитування.
 */
function defaultLoadTransport(): (() => Promise<RealtimeTransport>) | null {
  const load = process.env.NEXT_PUBLIC_REALTIME === '1' ? () => import('./realtime').then((m) => m.getRealtimeTransport()) : null;
  return load && realtimeUrl() ? load : null;
}

const defaultTimers: SiteTimers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
};

/** Той самий знімок (повтор опитування чи події) — слухачам не шлемо. */
function sameSnapshot(a: SiteState | undefined, b: SiteState): boolean {
  return !!a && a.version === b.version && a.at === b.at && a.outage === b.outage;
}

/**
 * Передстартова збірка: перше читання — знімок збірки (без мережі), як і раніше. Повторне (`refresh` після `price-changed`,
 * SPEC-17 AC-55) читає `GET /api/site/state` один раз: версія ціни пасу на сервері може бути не 1; невдача → знімок збірки.
 */
function prelaunchSite(buildSnapshot: (() => SiteState) | undefined, fetchState: SiteFetch): SiteService {
  if (!buildSnapshot) throw new Error('createHttpSite: prelaunch build needs a buildSnapshot provider');
  const snapshot = buildSnapshot();
  let reads = 0;
  return {
    state: async () => {
      if (reads++ === 0) return ok(snapshot);
      try {
        const res = await fetchState(SITE_STATE_URL, { credentials: 'omit' });
        const state = res.ok ? parseSiteState(await res.json()) : null;
        if (state) return ok(state);
      } catch {
        /* the build snapshot stays */
      }
      return ok(snapshot);
    },
    subscribe: () => () => {},
    peek: () => snapshot,
  };
}

export function createHttpSite(options: HttpSiteOptions = {}): SiteService {
  if (options.prelaunch ?? process.env.NEXT_PUBLIC_PRELAUNCH === '1') return prelaunchSite(options.buildSnapshot, options.fetch ?? ((input, init) => globalThis.fetch(input, init)));
  const fetchState: SiteFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const loadTransport = options.loadTransport === undefined ? defaultLoadTransport() : options.loadTransport;
  const timers = options.timers ?? defaultTimers;
  const names = options.channels ?? sharedChannelNames();

  let last: SiteState | undefined;
  const listeners = new Set<(event: SiteEvent) => void>();
  /** Живе підключення (є слухачі): транспорт, таймер, відписки. */
  let live: { stop(): void } | null = null;

  /** Застосувати знімок за правилом `applySiteEvent`; слухачам — лише коли щось змінилося. */
  function apply(state: SiteState): SiteState {
    names.offer(state.channels);
    const next = applySiteEvent(last, { type: 'snapshot', state });
    if (next === last || sameSnapshot(last, next)) return last ?? next;
    last = next;
    const event: SiteEvent = { type: 'snapshot', state: next };
    for (const l of [...listeners]) l(event);
    return next;
  }

  async function read(): Promise<ApiResult<SiteState>> {
    let res: SiteFetchResponse;
    try {
      res = await fetchState(SITE_STATE_URL, { credentials: 'omit' });
    } catch {
      return fail('network');
    }
    if (!res.ok) return fail('unavailable', { message: `GET ${SITE_STATE_URL} → ${res.status}` });
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      body = undefined;
    }
    const state = parseSiteState(body);
    return state ? ok(state) : fail('unavailable', { message: 'invalid site state' });
  }

  function start(): { stop(): void } {
    let stopped = false;
    let transport: RealtimeTransport | null = null;
    let timer: unknown;
    let timerSet = false;
    const offs: Array<() => void> = [];

    const connected = () => transport?.state() === 'connected';

    const schedule = () => {
      if (timerSet) timers.clearTimeout(timer);
      timerSet = true;
      timer = timers.setTimeout(poll, connected() ? SITE_POLL_ONLINE_MS : SITE_POLL_OFFLINE_MS);
    };

    function poll(): void {
      if (stopped) return;
      // `schedule` знімає ще не спрацьований таймер (виклик не з таймера: `onResync`, перехід у `connected`).
      schedule();
      void read().then((r) => {
        if (!stopped && r.ok) apply(r.value);
      });
    }

    schedule();

    if (loadTransport) {
      loadTransport()
        .then((t) => {
          if (stopped) return;
          transport = t;
          // Лише ім'я від сервера (AC-2); поки його нема — перечитування.
          offs.push(
            names.whenKnown((channels) => {
              if (stopped) return;
              offs.push(
                t.subscribe(channels.siteState, {
                  onEvent: (envelope: RealtimeEnvelope) => {
                    if (envelope.type !== 'snapshot') return;
                    const state = parseSiteState(envelope.data);
                    if (state) apply(state);
                  },
                  onResync: poll,
                }),
              );
            }),
          );
          // Перехід у `connected` і з нього міняє крок перечитування; поки не `connected` — 15 с від цієї миті.
          // Щойно `connected` — одне перечитування: перша підписка не знає позиції в історії каналу, тож знімок,
          // опублікований між читанням стану й підпискою, інакше чекав би до 30 с (SPEC-16 P16b, AC-45 e2e).
          offs.push(
            t.onStateChange((s: ConnectionState) => {
              if (stopped) return;
              if (s === 'connected') poll();
              else schedule();
            }),
          );
          schedule();
        })
        .catch(() => {
          /* realtime недоступний: лишається перечитування кожні 15 с */
        });
    }

    return {
      stop() {
        stopped = true;
        if (timerSet) timers.clearTimeout(timer);
        timerSet = false;
        for (const off of offs.splice(0)) off();
      },
    };
  }

  // Підписки інших адаптерів чекають на імена: знімок прочитаємо на їхнє прохання (SPEC-16 AC-2).
  names.setRequester(() => {
    void read().then((r) => {
      if (r.ok) apply(r.value);
    });
  });

  return {
    async state() {
      const r = await read();
      return r.ok ? ok(apply(r.value)) : r;
    },
    subscribe(cb) {
      listeners.add(cb);
      live ??= start();
      return () => {
        if (!listeners.delete(cb) || listeners.size > 0) return;
        live?.stop();
        live = null;
      };
    },
    peek: () => last,
  };
}

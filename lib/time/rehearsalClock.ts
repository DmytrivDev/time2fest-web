/**
 * Репетиція (SPEC-07, AC-57): подія `clock` публічного каналу стану сайту → `TimeSource.resync()`.
 * Ім'я каналу — лише від сервера (`channels.siteState` знімка сайту, SPEC-16 AC-2); до нього — без підписки.
 * Транспорт підвантажується динамічно; сам модуль підключається лише за ознакою збірки (NFR-3).
 */
import { sharedChannelNames } from '@/lib/api/http/channelNames';

export const RESYNC_DEBOUNCE_MS = 500;

interface Envelope {
  type?: unknown;
}
interface Transport {
  subscribe(
    channel: string,
    listener: { onEvent(event: Envelope): void; onResync?(): void; onForbidden?(): void },
  ): () => void;
}

interface Names {
  whenKnown(cb: (channels: { siteState: string }) => void): () => void;
}

export interface RehearsalClockDeps {
  loadTransport?: () => Promise<Transport>;
  /** Імена каналів від сервера; типово — спільні для сторінки. */
  channels?: Names;
  setTimer?: (fn: () => void, ms: number) => () => void;
}

export function startRehearsalClock(source: { resync(): unknown }, deps: RehearsalClockDeps = {}): () => void {
  const load =
    deps.loadTransport ??
    // Прапорець збірки (як `site.ts`): без `NEXT_PUBLIC_REALTIME` гілка з `import()` мертва, `centrifuge` не в пакеті.
    // Адреса — від хоста в рантаймі (`getRealtimeTransport`); без неї транспорт не підключається.
    (process.env.NEXT_PUBLIC_REALTIME === '1'
      ? async () => (await import('@/lib/api/http/realtime')).getRealtimeTransport() as unknown as Transport
      : () => Promise.reject(new Error('[rehearsal] realtime off in this build')));
  const setTimer =
    deps.setTimer ??
    ((fn, ms) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    });
  const names = deps.channels ?? sharedChannelNames();
  let stopped = false;
  let unsubscribe: (() => void) | null = null;
  let cancelNames: (() => void) | null = null;
  let cancelDebounce: (() => void) | null = null;

  const schedule = (): void => {
    cancelDebounce?.();
    cancelDebounce = setTimer(() => {
      cancelDebounce = null;
      if (!stopped) void source.resync();
    }, RESYNC_DEBOUNCE_MS);
  };

  void load()
    .then((transport) => {
      if (stopped) return;
      cancelNames = names.whenKnown((channels) => {
        if (stopped) return;
        unsubscribe = transport.subscribe(channels.siteState, {
          onEvent: (event) => {
            if (event.type === 'clock') schedule();
          },
          onResync: schedule,
        });
      });
    })
    .catch(() => {
      /* realtime недоступний: лишається періодична синхронізація */
    });

  return () => {
    stopped = true;
    cancelDebounce?.();
    cancelDebounce = null;
    cancelNames?.();
    cancelNames = null;
    unsubscribe?.();
    unsubscribe = null;
  };
}

/**
 * Імена каналів realtime від сервера (SPEC-16 AC-1, AC-2, [А15]).
 *
 * Сервер кладе `channels` у знімок `GET /api/site/state` (і в подію `snapshot`); адаптер `site` віддає сюди перший
 * знімок, що їх має. Решта адаптерів (`site`, `live`, годинник репетиції, особистий канал) підписується лише за цими
 * іменами й лише коли вони вже відомі. Клієнт ніколи не складає імен сам: знімок без `channels` (запасний чи аварійний
 * документ краю з R2, EC-18) — жодної підписки, лишається перечитування.
 *
 * Імена сталі на процес сервера, тож виграє перший відомий набір; пізніший знімок без `channels` його не стирає.
 */
import type { SiteChannels } from '@time2fest/contracts';

export type { SiteChannels };

export interface ChannelNames {
  /** Відомі імена або `undefined`. */
  get(): SiteChannels | undefined;
  /** Імена зі знімка; перші відомі лишаються (знімок без `channels` нічого не змінює). */
  offer(channels: SiteChannels | undefined): void;
  /**
   * `cb` — одразу, якщо імена відомі, інакше один раз, коли прийдуть; повертає скасування. Поки імен нема, один раз
   * просить прочитати знімок (`setRequester`), щоб підписка не чекала на чуже читання.
   */
  whenKnown(cb: (channels: SiteChannels) => void): () => void;
  /** Хто читає знімок на прохання `whenKnown` (адаптер `site`). */
  setRequester(request: (() => void) | null): void;
}

export function createChannelNames(): ChannelNames {
  let known: SiteChannels | undefined;
  let request: (() => void) | null = null;
  let requested = false;
  const waiting = new Set<(channels: SiteChannels) => void>();

  const ask = () => {
    if (requested || !request) return;
    requested = true;
    request();
  };

  return {
    get: () => known,
    offer(channels) {
      if (known || !channels) return;
      known = { ...channels };
      const now = known;
      for (const cb of [...waiting]) {
        waiting.delete(cb);
        cb(now);
      }
    },
    whenKnown(cb) {
      if (known) {
        cb(known);
        return () => {};
      }
      waiting.add(cb);
      ask();
      return () => {
        waiting.delete(cb);
      };
    },
    setRequester(next) {
      request = next;
      requested = false;
      if (next && waiting.size > 0 && !known) ask();
    },
  };
}

let shared: ChannelNames | undefined;

/** Спільні імена процесу сторінки (адаптери за замовчуванням). */
export function sharedChannelNames(): ChannelNames {
  shared ??= createChannelNames();
  return shared;
}

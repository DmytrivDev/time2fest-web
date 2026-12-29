/**
 * Адаптер `http` домену `rating` (SPEC-19 частина B, AC-40). Рецепт — `docs/backend/frontend-seam.md` §6.0 (як `notifications.ts`):
 * відповіді перевіряють безzod-охоронці `@time2fest/contracts` (`ratingGuard`), помилки — `errorOf`.
 * - `board` — публічний `GET /api/rating` (кеш CDN, без особистих даних) + `GET /api/me/rating-votes` (оцінки людини), злиті
 *   в один `RatingBoard`. Без сесії оцінок немає (`unauthorized` → порожньо); решта помилок «мої оцінки» — помилка дошки.
 * - `vote` — `PUT /api/me/rating-votes/:eventId` `{stars}`; відмова несе причину контракту в `error.reason`
 *   (`no-stamp|not-rated` — `forbidden`, `not-open|closed` — `conflict`).
 * - `subscribe` — публічний канал `rating` (`{type:'rating', id, data:{rows,totalVotes}}`, знімок раз на 30–60 с). Ім’я лише від
 *   сервера: з префікса особистого каналу (`user:<р>#` → `rating:<р>state`, як `notifPrefixOf`). Без транспорту — перечитування
 *   публічної дошки щохвилини (і при поверненні на вкладку). `mine` у події не передається — свої оцінки веде кеш хука.
 */
import { isMineVotes, isRatingBoard, isRatingEvent, isRatingVoteResult } from '@time2fest/contracts';
import type { MineVotes, RatingAggregate, RatingBoard, RatingService } from '../contracts/rating';
import { fail, ok, type ApiResult } from '../result';
import { errorOf } from './errors';
import { sharedChannelNames, type ChannelNames } from './channelNames';
import type { ProfileFetch, ProfileFetchResponse } from './profile';
import type { RealtimeTransport } from './realtime/types';
import { siteFetch } from './siteFetch';

export const RATING_URLS = {
  board: '/api/rating',
  mine: '/api/me/rating-votes',
} as const;

/** Період перечитування без транспорту (мс). */
export const RATING_REFETCH_MS = 60_000;

export interface HttpRatingOptions {
  fetch?: ProfileFetch;
  /** Префікс адрес запитів; `''` (типово) — той самий origin. */
  baseUrl?: string;
  /** Транспорт чи його завантажувач; `null` — realtime немає (перечитування). */
  transport?: RealtimeTransport | (() => Promise<RealtimeTransport>) | null;
  /** Імена каналів від сервера; типово — спільні. */
  channels?: ChannelNames;
  /** Період перечитування без транспорту (мс). */
  refetchMs?: number;
}

/** `user:<р>#` → `rating:<р>state` (публічний канал ряду `rating` реєстру: простір `rating`, основа `state`); інший вигляд — `null`. */
export function ratingChannelOf(personalPrefix: string): string | null {
  const m = /^user:(.*)#$/.exec(personalPrefix);
  return m ? `rating:${m[1]}state` : null;
}

export function createHttpRating(options: HttpRatingOptions = {}): RatingService {
  const doFetch: ProfileFetch = options.fetch ?? ((input, init) => siteFetch(input, init));
  const base = options.baseUrl ?? '';
  const transportOpt = options.transport ?? null;
  const names = options.channels ?? sharedChannelNames();
  const refetchMs = options.refetchMs ?? RATING_REFETCH_MS;

  let transportPromise: Promise<RealtimeTransport | null> | undefined;
  function getTransport(): Promise<RealtimeTransport | null> {
    transportPromise ??= (async () => {
      if (!transportOpt) return null;
      return typeof transportOpt === 'function' ? transportOpt() : transportOpt;
    })().catch(() => null);
    return transportPromise;
  }

  async function call<T>(url: string, method: 'GET' | 'PUT', body: unknown, parse: (value: unknown) => T | null): Promise<ApiResult<T>> {
    let res: ProfileFetchResponse;
    try {
      res = await doFetch(`${base}${url}`, {
        method,
        credentials: 'include',
        ...(method === 'GET' ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }),
      });
    } catch {
      return fail('network');
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      json = undefined;
    }
    const env = json as { ok?: unknown; value?: unknown } | null | undefined;
    if (!res.ok || !env || typeof env !== 'object' || env.ok !== true) return { ok: false, error: errorOf(json, res.status) };
    const value = parse(env.value);
    return value === null ? fail('unavailable', { message: `invalid ${url} response` }) : ok(value);
  }

  const readPublic = () => call(RATING_URLS.board, 'GET', undefined, (v) => (isRatingBoard(v) ? (v as Omit<RatingBoard, 'mine'>) : null));
  const readMine = () => call(RATING_URLS.mine, 'GET', undefined, (v) => (isMineVotes(v) ? (v as MineVotes) : null));

  const listeners = new Set<(rows: readonly RatingAggregate[], totalVotes: number) => void>();
  let live: { stop(): void } | null = null;

  function startLive(): { stop(): void } {
    let stopped = false;
    let off: (() => void) | undefined;
    let cancelNames: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let channel = '';

    const emit = (rows: readonly RatingAggregate[], totalVotes: number) => {
      for (const l of [...listeners]) l(rows, totalVotes);
    };
    const refetch = async () => {
      const r = await readPublic();
      if (!stopped && r.ok) emit(r.value.rows, r.value.totalVotes);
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
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', onVisible);
      document.addEventListener('visibilitychange', onVisible);
    }

    void (async () => {
      const transport = await getTransport();
      if (stopped) return;
      if (!transport) {
        schedule(); // realtime немає: щохвилини
        return;
      }
      cancelNames = names.whenKnown((c) => {
        const next = ratingChannelOf(c.personalPrefix);
        if (stopped || next === null || next === channel) return;
        off?.();
        channel = next;
        off = transport.subscribe(next, {
          onEvent: (envelope) => {
            if (isRatingEvent(envelope)) {
              const data = (envelope as { data: { rows: readonly RatingAggregate[]; totalVotes: number } }).data;
              emit(data.rows, data.totalVotes);
            }
          },
          onResync: () => void refetch(),
        });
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
    async board() {
      const [pub, mine] = await Promise.all([readPublic(), readMine()]);
      if (!pub.ok) return pub;
      if (mine.ok) return ok({ ...pub.value, mine: mine.value });
      // Без сесії оцінок людини немає — це не збій дошки.
      if (mine.error.code === 'unauthorized') return ok({ ...pub.value, mine: {} });
      return mine;
    },
    subscribe(onRows) {
      listeners.add(onRows);
      live ??= startLive();
      return () => {
        if (!listeners.delete(onRows) || listeners.size > 0) return;
        live?.stop();
        live = null;
      };
    },
    vote(eventId, stars) {
      return call(`${RATING_URLS.mine}/${encodeURIComponent(eventId)}`, 'PUT', { stars }, (v) =>
        isRatingVoteResult(v) ? (v as { eventId: string; stars: typeof stars }) : null,
      );
    },
  };
}

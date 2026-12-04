/**
 * Контракт домену «Рейтинг святкувань» (`docs/backend/frontend-seam.md`): голоси зберігає й рахує сервер (байєсове
 * середнє, місце); клієнт додає назви з каталогу (`lib/rating/rating.ts` → чиста частина) і свою оцінку оптимістично.
 * Імітація «оцінок світу» (`worldVotes`) — лише в `sim`.
 */
import type { ApiResult, Unsubscribe } from '../result';
import type { Stars } from '@/lib/data/types';
import type { MineVotes, RatingAggregate, RatingBoard as PublicRatingBoard, RatingVoteReason } from '@time2fest/contracts';

// One copy of the wire types: `packages/contracts/src/rating.ts` (SPEC-19 part B). `Stars` of the site is the same union.
export { RATING_VOTE_REASONS } from '@time2fest/contracts';
export type { MineVotes, RatingAggregate, RatingVoteReason } from '@time2fest/contracts';

/**
 * Дошка для сайту: публічна частина (`GET /api/rating`, без особистих даних; місця й оцінки порахував сервер) плюс
 * оцінки цієї людини (`mine`, `GET /api/me/rating-votes`).
 */
export type RatingBoard = PublicRatingBoard & {
  /** Оцінки цієї людини. */
  mine: MineVotes;
};

/** Підсумок голосу для хука: прийнято, або причина відмови з контракту (`failed` — будь-яка інша: мережа, ліміт, збій). */
export type VoteOutcome = { ok: true } | { ok: false; reason: RatingVoteReason | 'failed' };

/** Відмови `vote`: `forbidden` `no-stamp` (оцінює лише той, хто має штамп), `conflict` `closed` | `not-open`. */
export interface RatingService {
  /** `GET /api/rating` (CDN `s-maxage=15`, без `mine`) + `GET /api/me/rating-votes`. */
  board(): Promise<ApiResult<RatingBoard>>;
  /**
   * Realtime: `rating` — новий знімок рядів раз на 30–60 с (не на кожен голос). `mine` — лише в `sim` (оцінки людини
   * змінюються на пристрої поза адаптером); у `http` не передається — свої оцінки веде кеш хука.
   */
  subscribe(onRows: (rows: readonly RatingAggregate[], totalVotes: number, mine?: MineVotes) => void): Unsubscribe;
  /** `PUT /api/me/rating-votes/:eventId` `{ stars }` — повторна оцінка замінює попередню. */
  vote(eventId: string, stars: Stars): Promise<ApiResult<{ eventId: string; stars: Stars }>>;
}

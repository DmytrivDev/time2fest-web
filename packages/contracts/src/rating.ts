/**
 * Rating wire vocabulary (SPEC-19 part B). Types and constants only: zod-free, re-exported from `index.ts`.
 * The service interface stays in `lib/api/contracts/rating.ts`; the schemas are in `rating.schemas.ts`.
 */

export type Stars = 1 | 2 | 3 | 4 | 5;
export const STARS = [1, 2, 3, 4, 5] as const satisfies readonly Stars[];

/** `ApiError.reason` of `PUT /api/me/rating-votes/:eventId`: `no-stamp`/`not-rated` are `forbidden`, `not-open`/`closed` are `conflict`; unknown event is `not_found`. */
export const RATING_VOTE_REASONS = ['no-stamp', 'closed', 'not-open', 'not-rated'] as const;
export type RatingVoteReason = (typeof RATING_VOTE_REASONS)[number];

/** One row of the public board: the server computes mean, weighted score and place. */
export interface RatingAggregate {
  eventId: string;
  /** Mean stars R and votes v. */
  mean: number;
  votes: number;
  /** Weighted score W. */
  score: number;
  place: number;
}

/** `GET /api/rating` (public, cached): no personal data, no `mine`. */
export interface RatingBoard {
  rows: readonly RatingAggregate[];
  totalVotes: number;
  closeAt: number;
  closed: boolean;
}

/** `GET /api/me/rating-votes`: this person's stars by event id. */
export type MineVotes = Readonly<Record<string, Stars>>;

/** `PUT /api/me/rating-votes/:eventId` body. */
export interface RatingVoteBody {
  stars: Stars;
}

/** Answer of the vote route. */
export interface RatingVoteResult {
  eventId: string;
  stars: Stars;
}

/** Event on the public channel `rating`: a fresh snapshot of the rows (once per 30-60 s, not per vote). */
export interface RatingEvent {
  type: 'rating';
  id: string;
  data: { rows: readonly RatingAggregate[]; totalVotes: number };
}

/**
 * Weighted score of the celebrations rating (Bayesian mean with adaptive trust and a floored prior):
 * `W = (v*R + m*P) / (v + m)`, where R is the mean stars of the celebration, v its votes, `P = min(R, C)`, C the mean of
 * the means of the voted celebrations, and `m = clamp(RATING_ALPHA * median(votes of voted rows), 1, 200)`.
 * With few votes the rows show nearly their own means; a below-average row is not lifted toward C; an above-average row
 * is shrunk toward C, so a small event cannot jump over those with hundreds of votes on a lucky mean. Pure; site and
 * server must rank identically.
 */

/** Share of the median votes taken as trust. */
export const RATING_ALPHA = 0.5;
/** Upper and lower bounds of the trust `m`. */
export const RATING_TRUST_MAX = 200;
export const RATING_TRUST_MIN = 1;

/** Score of a row. No votes: the global mean (no own score). */
export function weightedScore(mean: number, votes: number, globalMean: number, m = RATING_TRUST_MAX): number {
  if (votes <= 0) return globalMean;
  return (votes * mean + m * Math.min(mean, globalMean)) / (votes + m);
}

export interface RatingTotals {
  eventId: string;
  /** Mean stars R. */
  mean: number;
  /** Votes v. */
  votes: number;
}

export interface PlacedRow extends RatingTotals {
  /** Weighted score W. */
  score: number;
  /** 1-based place. */
  place: number;
}

/** Mean of all voted celebrations C: the mean of the means of rows with votes (none: `fallback`). */
export function globalMeanOf(rows: readonly RatingTotals[], fallback = 4.3): number {
  const voted = rows.filter((r) => r.votes > 0);
  return voted.length ? voted.reduce((n, r) => n + r.mean, 0) / voted.length : fallback;
}

/** Adaptive trust `m` of the board: `clamp(RATING_ALPHA * median(votes of rows with votes), 1, 200)`; no votes: the minimum. */
export function trustOf(rows: readonly RatingTotals[]): number {
  const v = rows.filter((r) => r.votes > 0).map((r) => r.votes).sort((a, b) => a - b);
  if (!v.length) return RATING_TRUST_MIN;
  const mid = v.length >> 1;
  const median = v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
  return Math.min(RATING_TRUST_MAX, Math.max(RATING_TRUST_MIN, RATING_ALPHA * median));
}

/**
 * Rows with votes first, ranked by W descending; ties by more votes, then by event id (ascending); rows without votes
 * last (a 0-vote row scores C and must not outrank a voted below-average row). Input is not mutated. C and m come
 * from the rows themselves.
 */
export function placeRows(rows: readonly RatingTotals[]): PlacedRow[] {
  const globalMean = globalMeanOf(rows);
  const m = trustOf(rows);
  return rows
    .map((r) => ({ ...r, score: weightedScore(r.mean, r.votes, globalMean, m), place: 0 }))
    .sort((a, b) => Number(b.votes > 0) - Number(a.votes > 0) || b.score - a.score || b.votes - a.votes || (a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0))
    .map((r, i) => ({ ...r, place: i + 1 }));
}

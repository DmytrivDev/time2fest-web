/**
 * Weighted score of the celebrations rating (Bayesian mean, as IMDb Top 250): `W = (v*R + m*C) / (v + m)`, where R is
 * the mean stars of the celebration, v its votes, C the mean of all celebrations, m the trust. Pure; site and server
 * must rank identically.
 */

/** Trust `m` of the formula. */
export const RATING_TRUST = 200;

export function weightedScore(mean: number, votes: number, globalMean: number, m = RATING_TRUST): number {
  return (votes * mean + m * globalMean) / (votes + m);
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

/** Mean of all celebrations C: the mean of the rows' means (empty: `fallback`). */
export function globalMeanOf(rows: readonly RatingTotals[], fallback = 4.3): number {
  return rows.length ? rows.reduce((n, r) => n + r.mean, 0) / rows.length : fallback;
}

/**
 * Rows ranked by W descending; ties by more votes, then by event id (ascending). Input is not mutated. `globalMean`
 * defaults to `globalMeanOf(rows)`.
 */
export function placeRows(rows: readonly RatingTotals[], globalMean = globalMeanOf(rows), m = RATING_TRUST): PlacedRow[] {
  return rows
    .map((r) => ({ ...r, score: weightedScore(r.mean, r.votes, globalMean, m), place: 0 }))
    .sort((a, b) => b.score - a.score || b.votes - a.votes || (a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0))
    .map((r, i) => ({ ...r, place: i + 1 }));
}

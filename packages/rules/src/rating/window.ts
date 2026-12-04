/** Voting window of an event in the celebrations rating (FR-RATE-02, FR-CLK-23). Pure; Δ works in the person's favour. */
import { RATING_OPEN_AFTER } from '../time/constants';
import { assertTolerance } from '../time/tolerance';
import type { Ms } from '../time/types';

export type VoteWindow = 'open' | 'not-open' | 'closed';

/** Minimal shape for the «rateable» rule (a catalog event). */
export interface RateableEventLike {
  isMainCelebration: boolean;
  type: string;
}

/** A show can be rated: the city's main celebration that is not «countdown-only». */
export function isRateableEvent(e: RateableEventLike): boolean {
  return e.isMainCelebration && e.type !== 'countdown-only';
}

/**
 * `not-open` before `midnight + 15 s − Δ`; `closed` from `closeAt + Δ`; `open` between (both ends: `−Δ` open, `+Δ − 1`
 * open, `+Δ` closed). Closed wins if the instants overlap.
 */
export function voteWindow(now: Ms, midnight: Ms, closeAt: Ms, delta = 0): VoteWindow {
  assertTolerance(delta);
  if (now >= closeAt + delta) return 'closed';
  if (now < midnight + RATING_OPEN_AFTER - delta) return 'not-open';
  return 'open';
}

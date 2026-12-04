/**
 * Guest-merge row `rating` (SPEC-19 AC-50, FR-RATE-06): the guest's votes move to the account; on an event both voted
 * the later vote stays. Idempotent for `(from, to)`: the guest's rows are gone after the first run. The totals change
 * only through the next snapshot (the store marks the season dirty).
 */
import type { RatingClock, RatingStore } from './ports';

export interface RatingLinkPorts {
  store: RatingStore;
  clock: RatingClock;
}

export function createRatingLink<D>(portsOf: (deps: D) => RatingLinkPorts): {
  key: string;
  link(input: { fromSubject: string; toSubject: string; deps: D }): Promise<void>;
} {
  return {
    key: 'rating',
    async link({ fromSubject, toSubject, deps }) {
      const { store, clock } = portsOf(deps);
      await store.mergeInto(fromSubject, toSubject, clock.now());
    },
  };
}

/**
 * Subject data of the rating (SPEC-19 AC-50): the row `rating` of `registries/subjectData.ts`. Export = the subject's
 * votes; erase and anonymise delete them (a vote without its subject means nothing) and mark the season dirty so the
 * next snapshot is computed without them.
 */
import type { SubjectDataHandler } from '../platform/subjectData';
import type { RatingClock, RatingStore } from './ports';

export const RATING_CAPABILITY = 'rating';

export function createRatingSubjectData(store: () => RatingStore, clock: () => RatingClock): SubjectDataHandler {
  return {
    capability: RATING_CAPABILITY,
    export: (subjectId) => store().exportFor(subjectId),
    erase: (subjectId) => store().eraseFor(subjectId, clock().now()),
    anonymise: (subjectId) => store().eraseFor(subjectId, clock().now()),
  };
}

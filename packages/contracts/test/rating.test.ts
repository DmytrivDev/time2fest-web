import { describe, expect, it } from 'vitest';
import { RATING_VOTE_REASONS, STARS } from '../src/rating';
import { isMineVotes, isRatingBoard, isRatingEvent, isRatingVoteBody, isRatingVoteResult } from '../src/ratingGuard';
import { mineVotesSchema, ratingBoardSchema, ratingEventSchema, ratingVoteBody, ratingVoteResultSchema } from '../src/schemas';
import { PUBLIC_ROUTES } from '../src/publicRoutes';

// SPEC-19 AC-40 / AC-46 / AC-47
const row = { eventId: 'e1', mean: 4.5, votes: 10, score: 4.31, place: 1 };
const board = { rows: [row], totalVotes: 10, closeAt: 123, closed: false };

describe('rating wire', () => {
  it('vote body: strict int 1..5, guard and schema agree', () => {
    const cases: [unknown, boolean][] = [
      [{ stars: 1 }, true],
      [{ stars: 5 }, true],
      [{ stars: 0 }, false],
      [{ stars: 6 }, false],
      [{ stars: 3.5 }, false],
      [{ stars: '3' }, false],
      [{ stars: 3, extra: 1 }, false],
      [{}, false],
      [null, false],
    ];
    for (const [v, ok] of cases) {
      expect(ratingVoteBody.safeParse(v).success, JSON.stringify(v)).toBe(ok);
      expect(isRatingVoteBody(v), JSON.stringify(v)).toBe(ok);
    }
    expect(STARS).toEqual([1, 2, 3, 4, 5]);
  });

  it('vote result, board, mine and event: guard and schema agree', () => {
    const cases: [string, unknown, boolean][] = [
      ['result', { eventId: 'e1', stars: 4 }, true],
      ['result', { eventId: 'e1', stars: 9 }, false],
      ['board', board, true],
      ['board', { ...board, mine: { e1: 3 } }, false],
      ['board', { ...board, rows: [{ ...row, place: 0 }] }, false],
      ['board', { ...board, rows: [{ ...row, extra: 1 }] }, false],
      ['mine', { e1: 3, e2: 5 }, true],
      ['mine', {}, true],
      ['mine', { e1: 0 }, false],
      ['event', { type: 'rating', id: 'r1', data: { rows: [row], totalVotes: 10 } }, true],
      ['event', { type: 'rating', id: 'r1', data: { rows: [row] } }, false],
    ];
    for (const [kind, v, ok] of cases) {
      const [schema, guard] =
        kind === 'result' ? [ratingVoteResultSchema, isRatingVoteResult] : kind === 'board' ? [ratingBoardSchema, isRatingBoard] : kind === 'mine' ? [mineVotesSchema, isMineVotes] : [ratingEventSchema, isRatingEvent];
      expect(schema.safeParse(v).success, `${kind} ${JSON.stringify(v)}`).toBe(ok);
      expect(guard(v), `${kind} ${JSON.stringify(v)}`).toBe(ok);
    }
  });

  it('reasons and the public route row', () => {
    expect(RATING_VOTE_REASONS).toEqual(['no-stamp', 'closed', 'not-open', 'not-rated']);
    expect(PUBLIC_ROUTES.find((r) => r.key === 'rating')).toMatchObject({ path: '/api/rating', allowedParams: [], freshMs: 15_000 });
  });
});

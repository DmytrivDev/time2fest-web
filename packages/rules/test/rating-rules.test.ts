/** SPEC-19 W38: rating rules (AC-43, AC-44, AC-45, AC-47). Numbers equal to the `lib/rating` fixtures. */
import { describe, expect, it } from 'vitest';
import { RATING_ALPHA, RATING_TRUST_MAX, RATING_TRUST_MIN, trustOf, globalMeanOf, isRateableEvent, placeRows, voteWindow, weightedScore } from '../src/rating';

describe('weightedScore', () => {
  it('constants and a fixed-m example', () => {
    expect(RATING_ALPHA).toBe(0.5);
    expect(RATING_TRUST_MAX).toBe(200);
    expect(RATING_TRUST_MIN).toBe(1);
    expect(weightedScore(4.8, 18_420, 4.3)).toBeCloseTo(4.795, 2);
    // below-average prior is floored: not lifted toward C
    expect(weightedScore(4.2, 14, 4.3)).toBeCloseTo(4.2, 9);
    expect(weightedScore(4.9, 14, 4.3, 200)).toBeLessThan(weightedScore(4.7, 9_870, 4.3, 200));
  });
  it('zero votes gives the global mean', () => {
    expect(weightedScore(0, 0, 4.3)).toBe(4.3);
  });
});

describe('trustOf', () => {
  it('half of the median votes of voted rows, clamped to 1..200', () => {
    expect(trustOf([])).toBe(1);
    expect(trustOf([{ eventId: 'a', mean: 4, votes: 0 }])).toBe(1);
    expect(trustOf([{ eventId: 'a', mean: 4, votes: 10 }])).toBe(5);
    expect(trustOf([{ eventId: 'a', mean: 4, votes: 1 }])).toBe(1);
    expect(trustOf([{ eventId: 'a', mean: 4, votes: 5000 }])).toBe(200);
    expect(trustOf([{ eventId: 'a', mean: 4, votes: 2 }, { eventId: 'b', mean: 4, votes: 8 }, { eventId: 'c', mean: 4, votes: 0 }])).toBe(2.5);
  });
});

const scoreOf = (rows: { eventId: string; mean: number; votes: number }[], id: string) => placeRows(rows).find((r) => r.eventId === id)!.score;

describe('adaptive rating formula', () => {
  it('1. one event with 10 votes shows its own mean', () => {
    const s = scoreOf([{ eventId: 'a', mean: 4.5, votes: 10 }], 'a');
    console.log('example 1 score', s);
    expect(Math.abs(s - 4.5)).toBeLessThan(0.01);
  });
  it('2. few votes: rows are ordered by their own means', () => {
    const out = placeRows([{ eventId: 'a', mean: 4.5, votes: 10 }, { eventId: 'b', mean: 4.8, votes: 8 }]);
    console.log('example 2 scores', out.map((r) => `${r.eventId}=${r.score.toFixed(3)}`).join(' '));
    expect(out.map((r) => r.eventId)).toEqual(['b', 'a']);
    expect(out[0]!.score - out[1]!.score).toBeGreaterThanOrEqual(0.1);
  });
  it('3. a small event does not jump over a big one on a lucky mean', () => {
    const rows = [{ eventId: 'berlin', mean: 4.6, votes: 1000 }, { eventId: 'small', mean: 5, votes: 10 }];
    for (let i = 0; i < 20; i++) rows.push({ eventId: `e${i}`, mean: 4.3, votes: 300 });
    const out = placeRows(rows);
    const berlin = out.find((r) => r.eventId === 'berlin')!;
    const small = out.find((r) => r.eventId === 'small')!;
    console.log('example 3 scores', berlin.score.toFixed(3), small.score.toFixed(3));
    expect(berlin.score).toBeGreaterThan(small.score);
    expect(berlin.place).toBeLessThan(small.place);
  });
  it('4. adding votes at the same mean never lowers the score (seeded property test)', () => {
    let seed = 20_261_204;
    const rnd = () => ((seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0) / 4_294_967_296);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
    const VOTES = [1, 2, 3, 5, 8, 10, 20, 50, 100, 300, 1000];
    const ADD = [1, 5, 20, 100, 1000];
    for (let n = 0; n < 2500; n++) {
      const rows = Array.from({ length: 1 + Math.floor(rnd() * 8) }, (_, i) => ({ eventId: `e${i}`, mean: 1 + rnd() * 4, votes: pick(VOTES) }));
      const i = Math.floor(rnd() * rows.length);
      const k = pick(ADD);
      const before = scoreOf(rows, rows[i]!.eventId);
      const after = scoreOf(rows.map((r, j) => (j === i ? { ...r, votes: r.votes + k } : r)), rows[i]!.eventId);
      expect(after).toBeGreaterThanOrEqual(before - 1e-9);
    }
  });
});

describe('placeRows (AC-47)', () => {
  it('ranks by W, ties by votes then event id, without mutating the input', () => {
    const rows = [
      { eventId: 'b', mean: 4, votes: 10 },
      { eventId: 'a', mean: 4, votes: 10 },
      { eventId: 'c', mean: 4, votes: 50 },
      { eventId: 'd', mean: 5, votes: 5000 },
    ];
    const snapshot = JSON.stringify(rows);
    const out = placeRows(rows);
    expect(out.map((r) => r.eventId)).toEqual(['d', 'c', 'a', 'b']);
    expect(out.map((r) => r.place)).toEqual([1, 2, 3, 4]);
    expect(JSON.stringify(rows)).toBe(snapshot);
  });
  it('rows without votes go last, even below a voted below-average row', () => {
    const placed = placeRows([
      { eventId: 'empty', mean: 0, votes: 0 },
      { eventId: 'low', mean: 2.0, votes: 3 },
      { eventId: 'high', mean: 4.8, votes: 10 },
    ]);
    expect(placed.map((r) => r.eventId)).toEqual(['high', 'low', 'empty']);
  });

  it('global mean defaults to the mean of means; empty falls back to 4.3', () => {
    expect(globalMeanOf([{ eventId: 'a', mean: 4, votes: 1 }, { eventId: 'b', mean: 5, votes: 9 }])).toBe(4.5);
    expect(globalMeanOf([{ eventId: 'a', mean: 4, votes: 1 }, { eventId: 'b', mean: 0, votes: 0 }])).toBe(4);
    expect(globalMeanOf([])).toBe(4.3);
    expect(placeRows([])).toEqual([]);
  });
});

describe('voteWindow (AC-43, AC-44)', () => {
  const M = 1_000_000;
  const CLOSE = M + 12 * 3_600_000;
  const D = 1_500;
  it('opening boundary, delta 0', () => {
    expect(voteWindow(M + 15_000 - 1, M, CLOSE)).toBe('not-open');
    expect(voteWindow(M + 15_000, M, CLOSE)).toBe('open');
  });
  it('opening boundary, delta in the persons favour', () => {
    expect(voteWindow(M + 15_000 - D - 1, M, CLOSE, D)).toBe('not-open');
    expect(voteWindow(M + 15_000 - D, M, CLOSE, D)).toBe('open');
  });
  it('closing boundary', () => {
    expect(voteWindow(CLOSE - 1, M, CLOSE)).toBe('open');
    expect(voteWindow(CLOSE, M, CLOSE)).toBe('closed');
    expect(voteWindow(CLOSE + D - 1, M, CLOSE, D)).toBe('open');
    expect(voteWindow(CLOSE + D, M, CLOSE, D)).toBe('closed');
  });
  it('rejects a bad delta', () => {
    expect(() => voteWindow(M, M, CLOSE, -1)).toThrow(RangeError);
  });
});

describe('isRateableEvent (AC-45)', () => {
  it('main celebration that is not countdown-only', () => {
    expect(isRateableEvent({ isMainCelebration: true, type: 'tv' })).toBe(true);
    expect(isRateableEvent({ isMainCelebration: true, type: 'countdown-only' })).toBe(false);
    expect(isRateableEvent({ isMainCelebration: false, type: 'tv' })).toBe(false);
  });
});

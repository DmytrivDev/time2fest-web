/** SPEC-19 W38: rating rules (AC-43, AC-44, AC-45, AC-47). Numbers equal to the `lib/rating` fixtures. */
import { describe, expect, it } from 'vitest';
import { RATING_TRUST, globalMeanOf, isRateableEvent, placeRows, voteWindow, weightedScore } from '../src/rating';

describe('weightedScore', () => {
  it('matches the lib/rating fixtures', () => {
    expect(RATING_TRUST).toBe(200);
    expect(weightedScore(4.8, 18_420, 4.3)).toBeCloseTo(4.795, 2);
    expect(weightedScore(4.9, 14, 4.3)).toBeCloseTo(4.34, 2);
    expect(weightedScore(4.9, 14, 4.3)).toBeLessThan(weightedScore(4.7, 9_870, 4.3));
  });
  it('zero votes gives the global mean', () => {
    expect(weightedScore(0, 0, 4.3)).toBe(4.3);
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
    const out = placeRows(rows, 4);
    expect(out.map((r) => r.eventId)).toEqual(['d', 'c', 'a', 'b']);
    expect(out.map((r) => r.place)).toEqual([1, 2, 3, 4]);
    expect(JSON.stringify(rows)).toBe(snapshot);
  });
  it('global mean defaults to the mean of means; empty falls back to 4.3', () => {
    expect(globalMeanOf([{ eventId: 'a', mean: 4, votes: 1 }, { eventId: 'b', mean: 5, votes: 9 }])).toBe(4.5);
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

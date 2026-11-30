/** SPEC-17 AC-34 [А17]: which Creem outcomes count as a provider failure. */
import { describe, expect, it } from 'vitest';
import { isProviderFailure, isRateLimited } from '../../src/domain/payments/failure';
import { eventModeMatches } from '../../src/domain/payments/mode';

describe('isProviderFailure', () => {
  it('timeout and network are failures', () => {
    expect(isProviderFailure({ kind: 'timeout' })).toBe(true);
    expect(isProviderFailure({ kind: 'network' })).toBe(true);
  });

  it.each([500, 502, 503, 401, 403])('http %i is a failure', (status) => {
    expect(isProviderFailure({ kind: 'http', status })).toBe(true);
  });

  it.each([400, 404, 409, 422, 429])('http %i (data we sent or our request rate) is not a failure', (status) => {
    expect(isProviderFailure({ kind: 'http', status })).toBe(false);
  });

  it('an unparseable answer is a failure even on 200', () => {
    expect(isProviderFailure({ kind: 'http', status: 200, unparseable: true })).toBe(true);
  });

  it('429 is rate-limited, not a provider failure (S17-01)', () => {
    expect(isRateLimited({ kind: 'http', status: 429 })).toBe(true);
    expect(isRateLimited({ kind: 'http', status: 503 })).toBe(false);
    expect(isRateLimited({ kind: 'timeout' })).toBe(false);
  });
});

describe('eventModeMatches (S17-08)', () => {
  it.each([
    ['test', 'test', true],
    ['sandbox', 'test', true],
    ['prod', 'test', false],
    ['prod', 'live', true],
    ['test', 'live', false],
    [undefined, 'live', true],
  ] as const)('%s under %s → %s', (mode, configured, ok) => {
    expect(eventModeMatches(mode, configured)).toBe(ok);
  });
});

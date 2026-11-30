/** SPEC-17 AC-34 [А17]: which Creem outcomes count as a provider failure. */
import { describe, expect, it } from 'vitest';
import { isProviderFailure } from '../../src/domain/payments/failure';

describe('isProviderFailure', () => {
  it('timeout and network are failures', () => {
    expect(isProviderFailure({ kind: 'timeout' })).toBe(true);
    expect(isProviderFailure({ kind: 'network' })).toBe(true);
  });

  it.each([500, 502, 503, 429, 401, 403])('http %i is a failure', (status) => {
    expect(isProviderFailure({ kind: 'http', status })).toBe(true);
  });

  it.each([400, 404, 409, 422])('http %i (data we sent) is not a failure', (status) => {
    expect(isProviderFailure({ kind: 'http', status })).toBe(false);
  });

  it('an unparseable answer is a failure even on 200', () => {
    expect(isProviderFailure({ kind: 'http', status: 200, unparseable: true })).toBe(true);
  });
});

/** SPEC-22a AC-28, AC-31 (+ SPEC-17 AC-11): the pass sale end of the holiday open at `now`. */
import { describe, expect, it } from 'vitest';
import { saleEndAt } from '../../src/domain/payments/saleWindow';

const ctx = { currentKey: '2026-27', currentEndMs: Date.parse('2027-01-15T00:00:00Z') };
const BASE = Date.parse('2027-01-01T14:00:00Z');

describe('saleEndAt', () => {
  it('before the current holiday ends: the configured sale end (closed from it to the season end)', () => {
    expect(saleEndAt(Date.parse('2026-12-20T00:00:00Z'), BASE, ctx)).toBe(BASE);
    expect(saleEndAt(Date.parse('2027-01-10T00:00:00Z'), BASE, ctx)).toBe(BASE);
    expect(saleEndAt(ctx.currentEndMs - 1, BASE, ctx)).toBe(BASE);
  });
  it('after the holiday: the next holiday sale end, a calendar year on (the sale is open again)', () => {
    expect(saleEndAt(ctx.currentEndMs, BASE, ctx)).toBe(Date.parse('2028-01-01T14:00:00Z'));
    expect(saleEndAt(Date.parse('2027-02-15T12:00:00Z'), BASE, ctx)).toBe(Date.parse('2028-01-01T14:00:00Z'));
    expect(saleEndAt(Date.parse('2028-01-20T00:00:00Z'), BASE, ctx)).toBe(Date.parse('2029-01-01T14:00:00Z'));
  });
});

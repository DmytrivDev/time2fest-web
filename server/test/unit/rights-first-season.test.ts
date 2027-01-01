/** A first-season pass also covers New Year 2027/28 (owner 2027-01-01); later seasons stay one holiday each. */
import { describe, expect, it } from 'vitest';
import { activeFrom, coversSeasonSql, isActive, passEndMs, passSeason } from '../../src/domain/rights/passSeason';

const ctx = { currentKey: '2026-27', currentEndMs: Date.parse('2027-12-01T00:00:00Z') };
const at = (s: string) => Date.parse(s);

describe('first-season pass', () => {
  it('is active through the next New Year and not after it', () => {
    for (const t of ['2027-01-02T00:00:00Z', '2027-12-31T22:00:00Z', '2028-01-15T12:00:00Z']) {
      expect(isActive({ season: '2026-27' }, at(t), ctx), t).toBe(true);
      expect('2026-27' >= activeFrom(at(t), ctx), t).toBe(true);
    }
    const late = at('2028-12-31T22:00:00Z');
    expect(isActive({ season: '2026-27' }, late, ctx)).toBe(false);
    expect('2026-27' >= activeFrom(late, ctx)).toBe(false);
  });
  it('a revoked pass stays inactive', () => {
    expect(isActive({ season: '2026-27', revokedAt: 1 }, at('2027-06-01T00:00:00Z'), ctx)).toBe(false);
  });
  it('a pass of the next season covers only its own holiday', () => {
    expect(passSeason(at('2027-12-10T00:00:00Z'), ctx)).toBe('2027-28');
    expect(passEndMs('2027-28', ctx)).toBe(at('2028-12-01T00:00:00Z'));
    expect(activeFrom(at('2029-01-01T00:00:00Z'), ctx)).toBe('2028-29');
  });
  it('the SQL rule names only the first season', () => {
    expect(coversSeasonSql('x.season', '$2')).toBe("(x.season = $2 OR (x.season = '2026-27' AND $2 = '2027-28'))");
  });
});

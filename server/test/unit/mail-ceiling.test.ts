import { describe, expect, it } from 'vitest';
import { admit } from '../../src/domain/mail/ceiling';

// SPEC-19 AC-61 / [А18]: class `reminder` yields to codes from 80 % of the primary provider, with no fallback.
describe('admit: class reminder (ceiling 100)', () => {
  const base = { primaryCeiling: 100, fallbackCeiling: 100, fallbackCount: 0 };
  it('below 80 % reminder goes to the primary', () => {
    expect(admit({ ...base, class: 'reminder', primaryCount: 79 })).toBe('primary');
  });
  it('from 80 % reminder is refused, a code is still sent (95 % -> primary)', () => {
    expect(admit({ ...base, class: 'reminder', primaryCount: 80 })).toBe('refuse');
    expect(admit({ ...base, class: 'code', primaryCount: 95 })).toBe('primary');
  });
  it('reminder never uses the fallback, even with room there; a code at 100 % does', () => {
    expect(admit({ ...base, class: 'reminder', primaryCount: 100 })).toBe('refuse');
    expect(admit({ ...base, class: 'code', primaryCount: 100 })).toBe('fallback');
  });
});

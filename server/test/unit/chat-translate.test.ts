/** SPEC-16 W32 — pure chat translation rules (AC-38, AC-41, EC-8). */
import { describe, expect, it } from 'vitest';
import {
  answerFrom,
  bucketEnd,
  CEILING_UNKNOWN_RETRY_MS,
  ceilingRetryAfterMs,
  isTranslateLang,
  translateStep,
} from '../../src/domain/chat/translate';

describe('chat translation rules', () => {
  it('AC-41: only the site languages are targets', () => {
    for (const to of ['uk', 'en', 'es', 'fr']) expect(isTranslateLang(to)).toBe(true);
    for (const to of ['de', 'ru', 'EN', '', null, 3]) expect(isTranslateLang(to)).toBe(false);
  });

  it('AC-41: `to` equal to the stored lang → the stored text, no AI', () => {
    expect(translateStep('uk', 'uk')).toEqual({ kind: 'same' });
    expect(translateStep('uk', 'en')).toEqual({ kind: 'ai', from: 'uk' });
  });

  it('EC-8: `und` (or no lang) → an AI call without `from`; the answer says `und`', () => {
    expect(translateStep('und', 'en')).toEqual({ kind: 'ai' });
    expect(translateStep(null, 'en')).toEqual({ kind: 'ai' });
    expect(answerFrom(null)).toBe('und');
    expect(answerFrom('pl')).toBe('pl');
  });

  it('AC-38: retryAfterMs runs to the end of the exhausted bucket (the later one when both)', () => {
    expect(bucketEnd('night:2026')).toBe(Date.UTC(2027, 0, 1, 14));
    expect(bucketEnd('month:2026-12')).toBe(Date.UTC(2027, 0, 1));
    expect(bucketEnd('month:2026-11')).toBe(Date.UTC(2026, 11, 1));
    expect(bucketEnd('other')).toBeNull();
    const now = Date.UTC(2026, 11, 31, 23);
    const night = { period: 'night:2026', usd: 100, ceilingUsd: 100 };
    const month = { period: 'month:2026-12', usd: 10, ceilingUsd: 200 };
    expect(ceilingRetryAfterMs(now, { night, month })).toBe(Date.UTC(2027, 0, 1, 14) - now);
    expect(ceilingRetryAfterMs(now, { night: null, month: { ...month, usd: 200 } })).toBe(Date.UTC(2027, 0, 1) - now);
    expect(ceilingRetryAfterMs(now, { night, month: { ...month, usd: 250 } })).toBe(Date.UTC(2027, 0, 1, 14) - now);
  });

  it('AC-38: ceiling reached with no bucket at it (store down) → a fixed retry', () => {
    const now = Date.UTC(2026, 10, 30);
    expect(ceilingRetryAfterMs(now, { night: null, month: { period: 'month:2026-11', usd: 1, ceilingUsd: 200 } })).toBe(CEILING_UNKNOWN_RETRY_MS);
  });
});

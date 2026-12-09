import { describe, expect, it } from 'vitest';
import {
  formatAgo,
  formatClock,
  formatCountdown,
  formatDurationShort,
  formatMidnightAgo,
  formatShortCountdown,
  formatTimeForViewer,
  formatUtcHint,
  setTimeHour12,
} from '@/lib/i18n/time';

const LONDON = Date.parse('2027-01-01T00:00:00Z');

describe('formatTimeForViewer', () => {
  it('«03:00 за вашим часом» без дати в той самий день (Київ)', () => {
    const r = formatTimeForViewer(LONDON + 60 * 60_000, {
      now: Date.parse('2027-01-01T00:30:00Z'),
      timeZone: 'Europe/Kyiv',
    });
    expect(r.time).toBe('03:00');
    expect(r.date).toBeNull();
    expect(r.text).toBe('03:00 за вашим часом');
  });

  it('дата, якщо інший день', () => {
    const r = formatTimeForViewer('2027-01-01T00:00:00Z', {
      now: Date.parse('2026-12-31T20:00:00Z'),
      timeZone: 'Europe/Kyiv',
    });
    expect(r.date).toBe('1 січня');
    expect(r.text).toBe('1 січня, 02:00 за вашим часом');
  });

  it('12/24 год за мовою', () => {
    expect(formatClock(LONDON + 15 * 3_600_000 + 5 * 60_000, { locale: 'uk', timeZone: 'UTC' })).toBe('15:05');
    expect(formatClock(LONDON + 15 * 3_600_000 + 5 * 60_000, { locale: 'en-US', timeZone: 'UTC' })).toMatch(
      /^3:05\sPM$/,
    );
  });

  it('UTC лише для підказки', () => {
    const r = formatTimeForViewer(LONDON, { now: LONDON, timeZone: 'America/New_York' });
    expect(r.text).not.toContain('UTC');
    expect(r.utcHint).toBe('00:00 UTC');
    expect(formatUtcHint('2026-12-31T18:15:00Z')).toBe('18:15 UTC');
  });
});

describe('«північ була … тому»', () => {
  it('Intl.RelativeTimeFormat', () => {
    expect(formatMidnightAgo(38 * 60_000)).toBe('північ була 38 хв тому');
    expect(formatAgo(38 * 60_000 + 59_000)).toBe('38 хв тому');
    expect(formatAgo(20_000)).toMatch(/^20 с(ек\.)? тому$/);
    expect(formatAgo(2 * 3_600_000 + 5 * 60_000)).toMatch(/^2 год\.? тому$/);
  });
});

describe('відлік', () => {
  it('00:22:15 і 0:59', () => {
    expect(formatCountdown((22 * 60 + 15) * 1_000)).toBe('00:22:15');
    expect(formatCountdown(3 * 3_600_000 + 1_000)).toBe('03:00:01');
    expect(formatCountdown(0)).toBe('00:00:00');
    expect(formatCountdown(-5_000)).toBe('00:00:00');
    expect(formatCountdown(400)).toBe('00:00:01');
    expect(formatShortCountdown(59_000)).toBe('0:59');
    expect(formatShortCountdown(60_000)).toBe('1:00');
    expect(formatShortCountdown(5_000)).toBe('0:05');
  });
});

describe('formatDurationShort (передстарт 4b): від доби — дні й години', () => {
  const H = 3_600_000;
  const far = 696 * H + 57 * 60_000;
  const near = 5 * H + 3 * 60_000;
  it.each([
    ['uk', '29 дн. 0 год', '5 год 3 хв'],
    ['en', '29 d 0 h', '5 h 3 min'],
    ['es', '29 d 0 h', '5 h 3 min'],
    ['fr', '29 j 0 h', '5 h 3 min'],
  ] as const)('%s', (locale, days, hours) => {
    expect(formatDurationShort(far, locale)).toBe(days);
    expect(formatDurationShort(near, locale)).toBe(hours);
  });
  it('межа доби: 23 год 59 хв — години, рівно 24 год — «1 дн. 0 год»', () => {
    expect(formatDurationShort(24 * H - 60_000, 'uk')).toBe('23 год 59 хв');
    expect(formatDurationShort(24 * H, 'uk')).toBe('1 дн. 0 год');
  });
});

describe('SPEC-25: phrases and clock per locale (AC-25)', () => {
  const at = Date.parse('2027-01-01T15:05:00Z');
  const now = Date.parse('2027-01-01T10:00:00Z');
  it.each([
    ['uk', '15:05 за вашим часом'],
    ['en', '3:05 PM your time'],
    ['es', '15:05 a tu hora'],
    ['fr', '15:05 à ton heure'],
  ])('«your time» phrase in %s', (locale, text) => {
    const r = formatTimeForViewer(at, { now, locale: locale as 'uk', timeZone: 'UTC' });
    expect(r.text.replace(/\s/g, ' ')).toBe(text);
  });

  it.each([
    ['uk', 'північ була'],
    ['es', 'la medianoche fue'],
    ['fr', 'minuit a eu lieu'],
  ])('midnight-ago in %s starts with the phrase', (locale, start) => {
    expect(formatMidnightAgo(5 * 60_000, locale).startsWith(start)).toBe(true);
  });

  it('hour12: true gives 12-hour clock in es and fr; false gives 24-hour in en', () => {
    setTimeHour12(true);
    try {
      expect(formatClock(at, { locale: 'es', timeZone: 'UTC' })).toMatch(/^3:05\s?p\.?\s?m\.?$/i);
      expect(formatClock(at, { locale: 'fr', timeZone: 'UTC' })).toMatch(/^3:05\s?PM$/i);
      setTimeHour12(false);
      expect(formatClock(at, { locale: 'en', timeZone: 'UTC' })).toBe('15:05');
    } finally {
      setTimeHour12(null);
    }
  });
});

/**
 * Рішення 2026-12-22: «свято завершено» після останньої півночі (паспорт) і «Північ … настала» у питаннях сторінки
 * країни після півночі поясу сторінки (для країни з кількома поясами — пояс сторінки, не перший пояс країни).
 */
import { describe, expect, it } from 'vitest';
import { faqWhenKey, pageEvents } from '@/components/country/countryHelpers';
import { getData } from '@/lib/data/load';
import { isFestOver, lastMidnightMs } from '@/lib/live/festOver';
import { countryPagesOf, mainPage, pageBySlug } from '@/lib/pages/countryPages';

const data = getData();
const HOUR = 3_600_000;

describe('isFestOver', () => {
  const last = lastMidnightMs(data.zones)!;

  it('the last midnight is the latest zone midnight of the season', () => {
    expect(last).toBe(Math.max(...data.zones.map((z) => z.midnightMs)));
  });

  it('false before the last midnight and for an unknown time; true from it on', () => {
    expect(isFestOver(0, data.zones)).toBe(false);
    expect(isFestOver(last - 60_000, data.zones)).toBe(false);
    expect(isFestOver(last, data.zones)).toBe(true);
    expect(isFestOver(last + 24 * HOUR, data.zones)).toBe(true);
    expect(isFestOver(last, [])).toBe(false);
  });
});

describe('faqWhenKey: phase of the page zone (multi-zone country)', () => {
  const us = data.countriesByIso.get('US')!;
  const pages = countryPagesOf(data, us, us.slug);
  const main = mainPage(pages)!;
  const west = pageBySlug(pages, 'california-nevada')!;
  const midnight = (page: typeof main) => pageEvents(data, 'US', page)[0]?.midnightMs;

  it('US: the base page takes its main zone (New York), the zone page its own (California)', () => {
    const ny = midnight(main)!;
    const ca = midnight(west)!;
    expect(ca - ny).toBe(3 * HOUR);
    const between = ny + HOUR;
    expect(faqWhenKey(ny, between)).toBe('aPast');
    expect(faqWhenKey(ca, between)).toBe('a');
    expect(faqWhenKey(ca, ca)).toBe('aPast');
    expect(faqWhenKey(ny, ny - 1)).toBe('a');
  });

  it('RU: the base page (Moscow) is still «настане» when the first zone of the country (Kamchatka) is past', () => {
    const ru = data.countriesByIso.get('RU')!;
    const ruPages = countryPagesOf(data, ru, ru.slug);
    const base = mainPage(ruPages)!;
    const at = (page: typeof base) => pageEvents(data, 'RU', page)[0]!.midnightMs;
    const firstPage = [...ruPages].sort((a, b) => at(a) - at(b))[0]!;
    expect(firstPage).not.toBe(base);
    const now = at(firstPage) + HOUR;
    expect(now).toBeLessThan(at(base));
    expect(faqWhenKey(at(firstPage), now)).toBe('aPast');
    expect(faqWhenKey(at(base), now)).toBe('a');
  });

  it('unknown time or no event: «настане»', () => {
    expect(faqWhenKey(midnight(main), 0)).toBe('a');
    expect(faqWhenKey(undefined, Date.UTC(2027, 0, 2))).toBe('a');
  });
});

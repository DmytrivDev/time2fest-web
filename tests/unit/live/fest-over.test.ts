/**
 * Рішення 2026-12-22: «свято завершено» після кінця свята (паспорт, `celebrationEndAt`, як сторінка підтримки) і «Північ … настала» у питаннях сторінки
 * країни після півночі поясу сторінки (для країни з кількома поясами — пояс сторінки, не перший пояс країни).
 */
import { describe, expect, it } from 'vitest';
import { faqWhenKey, pageEvents } from '@/components/country/countryHelpers';
import { getData } from '@/lib/data/load';
import { isFestOver } from '@/lib/live/festOver';
import { celebrationEndAt, toastSeason } from '@time2fest/rules/time';
import { countryPagesOf, mainPage, pageBySlug } from '@/lib/pages/countryPages';

const data = getData();
const HOUR = 3_600_000;

describe('isFestOver: the same end as the support page (celebrationEndAt)', () => {
  const end = celebrationEndAt(data);
  const last = Math.max(...data.zones.map((z) => z.midnightMs));

  it('the end is the last midnight + 2 h, and the support page says «after» from the same moment', () => {
    expect(end).toBe(last + 2 * HOUR);
    expect(toastSeason(end, data)).toBe('during');
    expect(toastSeason(end + 1, data)).toBe('after');
  });

  it('false before the end (also right after the last midnight) and for an unknown time; true after it', () => {
    expect(isFestOver(0, data)).toBe(false);
    expect(isFestOver(last + HOUR, data)).toBe(false);
    expect(isFestOver(end, data)).toBe(false);
    expect(isFestOver(end + 1, data)).toBe(true);
    expect(isFestOver(end + 24 * HOUR, data)).toBe(true);
    expect(isFestOver(end + 1, { zones: [] })).toBe(false);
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

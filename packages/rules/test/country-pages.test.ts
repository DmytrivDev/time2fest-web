/** SPEC-24 D1: сторінки країни — порядок, основна сторінка, регіони США, один пояс, невідомий слаг (AC-1, AC-3, AC-4). */
import { describe, expect, it } from 'vitest';
import {
  countryPages,
  hasZonePages,
  mainPage,
  pageBySlug,
  pageOfCity,
  pageOfZone,
  pageUnitKey,
  zonePagePath,
  type PageCity,
} from '../src/pages';

/** Пояс `utc±HHMM` → порядок за північчю (схід раніше). */
const zoneOrder = (id: string) => {
  const m = /^utc([+-])(\d{2})(\d{2})$/.exec(id)!;
  return -(m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
};

const AU: PageCity[] = [
  { id: 'perth', zoneId: 'utc+0800', pageSlug: 'perth', isCountryMain: true },
  { id: 'melbourne', zoneId: 'utc+1100' },
  { id: 'sydney', zoneId: 'utc+1100', pageSlug: 'sydney', isCountryMain: true },
  { id: 'adelaide', zoneId: 'utc+1030', pageSlug: 'adelaide', isCountryMain: true },
];

const US: PageCity[] = [
  { id: 'chicago', zoneId: 'utc-0600', pageSlug: 'chicago', regionId: 'chicago', isCountryMain: true },
  { id: 'dallas', zoneId: 'utc-0600', pageSlug: 'texas', regionId: 'texas' },
  { id: 'boston', zoneId: 'utc-0500', pageSlug: 'new-england', regionId: 'new-england' },
  { id: 'new-york', zoneId: 'utc-0500', pageSlug: 'new-york', regionId: 'new-york', isCountryMain: true },
  { id: 'las-vegas', zoneId: 'utc-0800', pageSlug: 'california-nevada', regionId: 'california-nevada' },
  { id: 'los-angeles', zoneId: 'utc-0800', pageSlug: 'california-nevada', regionId: 'california-nevada', isCountryMain: true },
];
const REGION_ORDER: Record<string, number> = { 'new-york': 0, 'new-england': 1, chicago: 0, texas: 1, 'california-nevada': 0 };

describe('countryPages', () => {
  it('orders zone pages by midnight; the main city page is main; cities without slug join the zone lead', () => {
    const pages = countryPages({ iso: 'AU', urlSlug: 'australia', mainCityId: 'sydney', cities: AU, zoneOrder });
    expect(pages.map((p) => p.slug)).toEqual(['sydney', 'adelaide', 'perth']);
    expect(pages.map((p) => p.path)).toEqual([
      '/country/australia/sydney/',
      '/country/australia/adelaide/',
      '/country/australia/perth/',
    ]);
    expect(pages[0]).toMatchObject({ main: true, zoneMain: true, cityIds: ['sydney', 'melbourne'], unitKey: 'AU' });
    expect(pages[2]).toMatchObject({ main: false, zoneMain: true, unitKey: 'AU@utc+0800' });
    expect(mainPage(pages)?.slug).toBe('sydney');
    expect(hasZonePages(pages)).toBe(true);
  });

  it('US: one page per region, grouped by zone, region order inside a zone, two cities on one region page', () => {
    const pages = countryPages({
      iso: 'US',
      urlSlug: 'united-states',
      mainCityId: 'new-york',
      cities: US,
      zoneOrder,
      regionOrder: (r) => REGION_ORDER[r],
    });
    expect(pages.map((p) => p.slug)).toEqual(['new-york', 'new-england', 'chicago', 'texas', 'california-nevada']);
    expect(pages.map((p) => p.zoneMain)).toEqual([true, false, true, false, true]);
    expect(pageBySlug(pages, 'california-nevada')?.cityIds).toEqual(['los-angeles', 'las-vegas']);
    expect(pageBySlug(pages, 'new-york')).toMatchObject({ main: true, unitKey: 'US', regionId: 'new-york' });
    expect(pageBySlug(pages, 'new-england')?.unitKey).toBe('US@utc-0500@new-england');
    expect(pageBySlug(pages, 'chicago')?.unitKey).toBe('US@utc-0600');
    expect(pageOfCity(pages, 'dallas')?.path).toBe('/country/united-states/texas/');
    expect(pageOfZone(pages, 'utc-0600')?.slug).toBe('chicago');
  });

  it('single-zone country: one page without slug, main', () => {
    const pages = countryPages({
      iso: 'JP',
      urlSlug: 'japan',
      mainCityId: 'tokyo',
      cities: [{ id: 'tokyo', zoneId: 'utc+0900', isCountryMain: true }],
      zoneOrder,
    });
    expect(pages).toEqual([
      { slug: null, path: '/country/japan/', zoneId: 'utc+0900', cityIds: ['tokyo'], main: true, zoneMain: true, unitKey: 'JP' },
    ]);
    expect(pageBySlug(pages, undefined)?.path).toBe('/country/japan/');
    expect(hasZonePages(pages)).toBe(false);
  });

  it('unknown slug → undefined; no cities → no pages', () => {
    const pages = countryPages({ iso: 'AU', urlSlug: 'australia', mainCityId: 'sydney', cities: AU, zoneOrder });
    expect(pageBySlug(pages, 'melbourne')).toBeUndefined();
    expect(pageBySlug(pages, null)).toBeUndefined();
    expect(countryPages({ iso: 'XX', urlSlug: 'x', cities: [], zoneOrder })).toEqual([]);
  });

  it('main falls back to the first page when mainCityId is unknown', () => {
    const pages = countryPages({ iso: 'AU', urlSlug: 'australia', mainCityId: 'nowhere', cities: AU, zoneOrder });
    expect(mainPage(pages)?.slug).toBe('sydney');
    expect(pages[0]!.main).toBe(true);
  });

  it('paths and unit keys', () => {
    expect(zonePagePath('chile', 'easter-island')).toBe('/country/chile/easter-island/');
    expect(zonePagePath('japan')).toBe('/country/japan/');
    expect(pageUnitKey('US', 'utc-0500', 'southeast')).toBe('US@utc-0500@southeast');
    expect(pageUnitKey('BR', 'utc-0400')).toBe('BR@utc-0400');
  });
});

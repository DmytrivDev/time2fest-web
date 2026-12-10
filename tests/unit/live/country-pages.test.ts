/** SPEC-24 W5/W8: сторінки країни на даних сайту (AC-1, AC-3, AC-4) і куди веде основа країни з кількома поясами (AC-8). */
import { describe, expect, it } from 'vitest';
import { getData } from '@/lib/data/load';
import { baseRedirectHref, baseRedirectTargets, countryPagesOf, hasZonePages, mainPage } from '@/lib/pages/countryPages';

const data = getData();
const pagesOf = (iso: string, urlSlug: string) => countryPagesOf(data, data.countriesByIso.get(iso)!, urlSlug);

describe('countryPagesOf (data)', () => {
  it('US: 15 region pages grouped by zone, new-york main', () => {
    const pages = pagesOf('US', 'united-states');
    expect(pages.map((p) => p.slug)).toEqual([
      'new-york', 'new-england', 'capital-region', 'southeast', 'great-lakes',
      'chicago', 'texas', 'deep-south', 'great-plains',
      'rocky-mountains', 'desert-southwest',
      'california-nevada', 'pacific-northwest',
      'alaska', 'hawaii',
    ]);
    expect(mainPage(pages)?.path).toBe('/country/united-states/new-york/');
    expect(pages.find((p) => p.slug === 'california-nevada')?.cityIds).toEqual(['los-angeles', 'las-vegas']);
  });

  it('every multi-zone country: one page per zone (US — per region), slugs [a-z0-9-]+ and unique, one main', () => {
    let multi = 0;
    for (const c of data.countries) {
      const pages = countryPagesOf(data, c, c.slug);
      if (!hasZonePages(pages)) {
        expect(pages.length).toBeLessThanOrEqual(1);
        continue;
      }
      multi++;
      const slugs = pages.map((p) => p.slug!);
      for (const s of slugs) expect(s).toMatch(/^[a-z0-9-]+$/);
      expect(new Set(slugs).size).toBe(slugs.length);
      expect(pages.filter((p) => p.main)).toHaveLength(1);
      if (c.iso !== 'US') expect(pages).toHaveLength(new Set(c.zoneIds).size);
    }
    expect(multi).toBe(20);
  });

  it('AU: Melbourne on the Sydney page; JP: one page without slug', () => {
    expect(pagesOf('AU', 'australia')[0]).toMatchObject({ slug: 'sydney', main: true, cityIds: ['sydney', 'melbourne'] });
    expect(pagesOf('JP', 'japan')).toMatchObject([{ slug: null, path: '/country/japan/' }]);
  });
});

describe('baseRedirectHref', () => {
  const t = baseRedirectTargets(data, pagesOf('US', 'united-states'));
  it('event → its page keeping e and s; zone → first page of the zone; nothing or unknown → main', () => {
    const withChain = { ...t, sources: { ...t.sources, evt_dallas_2027: ['x1'] } };
    expect(baseRedirectHref('?e=evt_dallas_2027&s=x1', withChain)).toBe('/country/united-states/texas/?e=evt_dallas_2027&s=x1');
    expect(baseRedirectHref('?e=evt_dallas_2027&s=x1', t)).toBe('/country/united-states/texas/?e=evt_dallas_2027');
    expect(baseRedirectHref('?zone=utc-0800', t)).toBe('/country/united-states/california-nevada/');
    expect(baseRedirectHref('', t)).toBe('/country/united-states/new-york/');
    expect(baseRedirectHref('?zone=utc+0900&e=nope', t)).toBe('/country/united-states/new-york/');
  });

  it('inherited keys and foreign source ids never leak into the result', () => {
    const main = '/country/united-states/new-york/';
    for (const k of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(baseRedirectHref(`?e=${k}`, t), k).toBe(main);
      expect(baseRedirectHref(`?zone=${k}`, t), k).toBe(main);
      expect(baseRedirectHref(`?e=evt_dallas_2027&s=${k}`, t), k).toBe('/country/united-states/texas/?e=evt_dallas_2027');
    }
    const href = baseRedirectHref('?e=constructor&zone=__proto__', t);
    expect(typeof href === 'string' && href.startsWith('/')).toBe(true);
  });
});

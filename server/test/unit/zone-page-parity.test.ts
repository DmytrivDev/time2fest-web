// SPEC-24 (D1, AC-20): the server's event page path equals the site rule's (`countryPages`) for every city of the real
// data, with the real zone order and the US region order; plus the pure page-slug rule (`domain/catalog/zonePages`).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { countryPages, mainPage, pageOfCity } from '@time2fest/rules/pages';
import { describe, expect, it } from 'vitest';
import type { StoredCatalog } from '../../src/catalog/ports';
import { fromData, mainCityIdsOf, prelaunchOf, urlSlugsOf, type CatalogCollection } from '../../src/domain/catalog/fromData';
import { cityPageSlugs } from '../../src/domain/catalog/zonePages';
import { catalogViewFrom } from '../../src/endpoints/catalogView';
import { countryPagePath, eventPagePath } from '../../src/notifications/zonePage';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (name: string) => JSON.parse(readFileSync(path.join(serverDir, '../data', name), 'utf8'));

type City = { id: string; pageSlug?: string; regionId?: string; isCountryMain?: boolean; events: { id: string }[] };
type Schedule = { zones: { id: string; order: number; countries: { iso: string; cities: City[] }[] }[] };
const schedule = read('schedule.json') as Schedule;
const prelaunch = read('prelaunch/countries.json');
const regions = new Map((read('prelaunch/regions.json') as { regions: { id: string; order: number }[] }).regions.map((r) => [r.id, r.order]));
const urlSlugs = urlSlugsOf(prelaunch);
const mainCityIds = mainCityIdsOf(prelaunch);

const source = fromData(read('schedule.json'), read('countries.json'), urlSlugs, mainCityIds);
const of = (c: CatalogCollection) => source.rows.filter((r) => r.collection === c).map((r) => ({ id: r.key, ...r.data }));
const stored: StoredCatalog = {
  season: { id: '1', key: '2026-27', generatedAt: source.season.generatedAt, tzdbVersion: source.season.tzdbVersion },
  zones: of('zones'),
  countries: of('countries'),
  cities: of('cities'),
  events: of('events'),
  traditions: [],
};
const view = catalogViewFrom(stored, 0);
const zoneOrder = new Map(schedule.zones.map((z) => [z.id, z.order]));

/** The site rule's pages of a country, from the schedule as the site binds it (`lib/pages/countryPages.ts`). */
function sitePages(iso: string, urlSlug: string) {
  const cities = schedule.zones.flatMap((z) =>
    z.countries
      .filter((c) => c.iso === iso)
      .flatMap((c) => c.cities.map((city) => ({ id: city.id, zoneId: z.id, pageSlug: city.pageSlug, regionId: city.regionId, isCountryMain: city.isCountryMain }))),
  );
  return countryPages({ iso, urlSlug, mainCityId: mainCityIds[iso], cities, zoneOrder: (z) => zoneOrder.get(z) ?? 0, regionOrder: (r) => regions.get(r) });
}

describe('server page paths = site rule (real data)', () => {
  const isos = [...new Set(schedule.zones.flatMap((z) => z.countries.map((c) => c.iso)))];

  it('every event of every city links to the page the site builds for its city', () => {
    let checked = 0;
    const mismatches: string[] = [];
    for (const iso of isos) {
      const c = view.country(iso);
      if (!c) continue;
      const pages = sitePages(iso, c.urlSlug);
      const links = { slug: c.slug, urlSlug: c.urlSlug, mainPageSlug: c.mainPageSlug, pageSlugOf: view.eventPageSlug };
      for (const city of schedule.zones.flatMap((z) => z.countries.filter((x) => x.iso === iso).flatMap((x) => x.cities))) {
        const site = pageOfCity(pages, city.id)?.path;
        for (const e of city.events) {
          const server = eventPagePath(links, e.id).split('?')[0];
          if (server !== site) mismatches.push(`${iso}/${city.id}/${e.id}: server ${server}, site ${site}`);
          checked += 1;
        }
      }
    }
    expect(mismatches).toEqual([]);
    expect(checked).toBeGreaterThan(200);
  });

  it("a country's main page (chat reply) is the site's main page", () => {
    const mismatches: string[] = [];
    for (const iso of isos) {
      const c = view.country(iso);
      if (!c) continue;
      const site = mainPage(sitePages(iso, c.urlSlug))?.path;
      const server = countryPagePath({ slug: c.slug, urlSlug: c.urlSlug, mainPageSlug: c.mainPageSlug });
      if (server !== site) mismatches.push(`${iso}: server ${server}, site ${site}`);
    }
    expect(mismatches).toEqual([]);
  });
});

describe('cityPageSlugs', () => {
  const city = (cityId: string, countryIso: string, zoneId: string, extra: { pageSlug?: string; isCountryMain?: boolean } = {}) => ({ cityId, countryIso, zoneId, ...extra });

  it('a single-zone country gets no slug, even with a stale pageSlug', () => {
    const r = cityPageSlugs([city('a', 'XX', 'z1', { pageSlug: 'stale', isCountryMain: true }), city('b', 'XX', 'z1')]);
    expect(r.city.size).toBe(0);
    expect(r.multiZone.has('XX')).toBe(false);
  });

  it('own slug, else the zone lead (main city first, then the smallest id), else none (no cityId fallback)', () => {
    const r = cityPageSlugs([
      city('z', 'XX', 'z1', { pageSlug: 'zed' }),
      city('m', 'XX', 'z1', { pageSlug: 'main', isCountryMain: true }),
      city('n', 'XX', 'z1'),
      city('q', 'XX', 'z2', { pageSlug: 'qq' }),
      city('p', 'XX', 'z2', { pageSlug: 'pp' }),
      city('o', 'XX', 'z2'),
      city('lone', 'XX', 'z3'),
    ]);
    expect(r.city.get('n')).toBe('main');
    expect(r.city.get('z')).toBe('zed');
    expect(r.city.get('o')).toBe('pp');
    expect(r.city.has('lone')).toBe(false);
    expect(r.zone.get('XX|z2')).toBe('pp');
  });

  it("an event of a zone without any slug links to the country's main page", () => {
    const tiny: StoredCatalog = {
      season: null,
      zones: [],
      countries: [{ iso: 'XX', slug: 'xx', mainPageSlug: 'main' }],
      cities: [city('m', 'XX', 'z1', { pageSlug: 'main', isCountryMain: true }), city('lone', 'XX', 'z2')],
      events: [{ eventId: 'e1', cityId: 'lone', countryIso: 'XX', zoneId: 'z2' }],
      traditions: [],
    };
    const v = catalogViewFrom(tiny, 0);
    expect(v.eventPageSlug('e1')).toBe('main');
  });
});

describe('prelaunchOf', () => {
  it('absent file (ENOENT) → undefined; bad JSON → an error naming the file', () => {
    const enoent = Object.assign(new Error('no such file'), { code: 'ENOENT' });
    expect(
      prelaunchOf(() => {
        throw enoent;
      }),
    ).toBeUndefined();
    expect(() =>
      prelaunchOf(() => {
        throw new SyntaxError('Unexpected token');
      }),
    ).toThrow(/prelaunch\/countries\.json: cannot be read \(SyntaxError/);
    expect(prelaunchOf(() => ({ countries: { AU: { urlSlug: 'australia', mainCityId: 'sydney' } } }))).toEqual({
      urlSlugs: { AU: 'australia' },
      mainCityIds: { AU: 'sydney' },
    });
  });
});

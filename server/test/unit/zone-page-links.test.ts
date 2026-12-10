// SPEC-24 W21 (AC-20): server links lead to the zone page of the event (`?e=` kept); a chat reply to the country's main page.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { StoredCatalog } from '../../src/catalog/ports';
import { fromData, mainCityIdsOf, urlSlugsOf, type CatalogCollection } from '../../src/domain/catalog/fromData';
import { catalogViewFrom } from '../../src/endpoints/catalogView';
import { liveHref } from '../../src/notifications/live';
import { countryPagePath, eventPagePath, zonePagePath } from '../../src/notifications/zonePage';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (name: string) => JSON.parse(readFileSync(path.join(serverDir, '../data', name), 'utf8'));
const prelaunch = read('prelaunch/countries.json');
const source = fromData(read('schedule.json'), read('countries.json'), urlSlugsOf(prelaunch), mainCityIdsOf(prelaunch));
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
const eventOf = (cityId: string) => String(stored.events.find((e) => e.cityId === cityId)?.eventId);
const pagesOf = (iso: string) => {
  const c = view.country(iso);
  if (!c) throw new Error(`fixture: ${iso}`);
  return { slug: c.slug, urlSlug: c.urlSlug, mainPageSlug: c.mainPageSlug, pageSlugOf: view.eventPageSlug, flagCode: c.flagCode };
};

describe('zone page paths (AC-20)', () => {
  it('zonePagePath', () => {
    expect(zonePagePath('australia', 'perth')).toBe('/country/australia/perth/');
    expect(zonePagePath('france')).toBe('/country/france/');
  });

  it('an event of a multi-zone country → its zone page; a second city of a zone → the zone main city page', () => {
    const perth = eventOf('perth');
    expect(liveHref(pagesOf('AU'), perth)).toBe(`/country/australia/perth/?e=${encodeURIComponent(perth)}`);
    expect(eventPagePath(pagesOf('AU'), eventOf('melbourne'))).toBe(`/country/australia/sydney/?e=${encodeURIComponent(eventOf('melbourne'))}`);
  });

  it('a US event → its region page', () => {
    expect(eventPagePath(pagesOf('US'), eventOf('boston'))).toBe(`/country/united-states/new-england/?e=${encodeURIComponent(eventOf('boston'))}`);
    expect(eventPagePath(pagesOf('US'), eventOf('las-vegas'))).toBe(`/country/united-states/california-nevada/?e=${encodeURIComponent(eventOf('las-vegas'))}`);
  });

  it('a single-zone country → the country page with its urlSlug (not the catalog slug)', () => {
    expect(view.country('AE')?.slug).toBe('oae');
    expect(eventPagePath(pagesOf('AE'), eventOf('dubai'))).toBe(`/country/united-arab-emirates/?e=${encodeURIComponent(eventOf('dubai'))}`);
    expect(eventPagePath(pagesOf('CN'), eventOf('beijing'))).toBe(`/country/china/?e=${encodeURIComponent(eventOf('beijing'))}`);
  });

  it('a chat reply → the main page (multi-zone) or the country page (single zone); no urlSlug → the slug', () => {
    expect(countryPagePath(pagesOf('AU'))).toBe('/country/australia/sydney/');
    expect(countryPagePath(pagesOf('US'))).toBe('/country/united-states/new-york/');
    expect(countryPagePath(pagesOf('AE'))).toBe('/country/united-arab-emirates/');
    expect(countryPagePath({ slug: 'oae' })).toBe('/country/oae/');
    expect(liveHref({ slug: 'ukraine', flagCode: 'UA' }, 'e 1')).toBe('/country/ukraine/?e=e%201');
    expect(liveHref(undefined, 'e1')).toBe('/');
  });
});

/**
 * Data files → catalog rows (AC-64, AC-75 … AC-78), ring 1: pure, no I/O.
 *
 * One row per record, in the form the collections store it. The same mapper feeds the import and the
 * seed. A row's `hash` is the sha256 of its canonical JSON (keys sorted, empty values dropped); the
 * import stores it as `importedHash` and compares it with the hash of the row as it is in the database
 * to tell an admin edit from an unchanged import.
 */
import { createHash } from 'node:crypto';
import type { CatalogCountries, CatalogSchedule } from '@time2fest/contracts';
import { cityPageSlugs, type PageCityRow } from './zonePages';

export const CATALOG_COLLECTIONS = ['zones', 'countries', 'cities', 'events', 'traditions'] as const;
export type CatalogCollection = (typeof CATALOG_COLLECTIONS)[number];

/** The natural key of each collection. */
export const NATURAL_KEYS: Readonly<Record<CatalogCollection, string>> = {
  zones: 'zoneId',
  countries: 'iso',
  cities: 'cityId',
  events: 'eventId',
  traditions: 'traditionId',
};

/** The fields the import owns, per collection: only these take part in the hash and the comparison. */
export const IMPORTED_FIELDS: Readonly<Record<CatalogCollection, readonly string[]>> = {
  zones: ['zoneId', 'order', 'offsetMinutes', 'midnightUtc', 'representativeCityId'],
  countries: ['iso', 'slug', 'urlSlug', 'mainPageSlug', 'name', 'gender', 'flagCode', 'zoneIds', 'illustrationId', 'howToText', 'gallery', 'popularity', 'sortIndex'],
  cities: ['cityId', 'countryIso', 'zoneId', 'name', 'landmark', 'celebrationType', 'mapPoint', 'isCountryMain', 'pageSlug', 'regionId', 'sortIndex'],
  events: ['eventId', 'cityId', 'zoneId', 'countryIso', 'midnightUtc', 'isMainCelebration', 'type', 'popularity', 'restrainedNote', 'slot', 'sortIndex'],
  traditions: ['traditionId', 'countryIso', 'title', 'text', 'iconId', 'sortIndex'],
};

export interface SourceRow {
  collection: CatalogCollection;
  key: string;
  data: Record<string, unknown>;
  hash: string;
}

export interface SourceSeason {
  key: string;
  generatedAt: string;
  tzdbVersion: string;
}

export interface SourceCatalog {
  season: SourceSeason;
  rows: SourceRow[];
}

/** Drops null, undefined, empty strings, empty arrays and empty objects, recursively. */
export function normalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    const items = value.map(normalize);
    return items.length === 0 ? undefined : items;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const v = normalize((value as Record<string, unknown>)[key]);
      if (v !== undefined) out[key] = v;
    }
    return Object.keys(out).length === 0 ? undefined : out;
  }
  if (value === null || value === undefined || value === '') return undefined;
  return value;
}

/** The sha256 of the canonical JSON of a row's imported fields. */
export function rowHash(collection: CatalogCollection, data: Record<string, unknown>): string {
  const picked: Record<string, unknown> = {};
  for (const field of IMPORTED_FIELDS[collection]) picked[field] = data[field];
  return createHash('sha256')
    .update(JSON.stringify(normalize(picked) ?? {}))
    .digest('hex');
}

function row(collection: CatalogCollection, data: Record<string, unknown>): SourceRow {
  const key = data[NATURAL_KEYS[collection]];
  if (typeof key !== 'string') throw new Error(`${collection}: row without a key`);
  return { collection, key, data, hash: rowHash(collection, data) };
}

/** The prelaunch countries file (`data/prelaunch/countries.json`), as far as the catalog reads it. */
export const URL_SLUGS_FILE = 'prelaunch/countries.json';

/**
 * SPEC-24 AC-21: the country page URL segment per ISO from `data/prelaunch/countries.json`
 * (`countries.<ISO>.urlSlug`). Anything that is not a slug string is left out.
 */
export function urlSlugsOf(prelaunch: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const countries = (prelaunch as { countries?: unknown } | null)?.countries;
  if (typeof countries !== 'object' || countries === null) return out;
  for (const [iso, value] of Object.entries(countries)) {
    const slug = (value as { urlSlug?: unknown } | null)?.urlSlug;
    if (typeof slug === 'string' && /^[a-z0-9-]+$/.test(slug)) out[iso] = slug;
  }
  return out;
}

/**
 * SPEC-24 AC-20: the main city per ISO from `data/prelaunch/countries.json` (`countries.<ISO>.mainCityId`).
 * Anything that is not a non-empty string is left out.
 */
export function mainCityIdsOf(prelaunch: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const countries = (prelaunch as { countries?: unknown } | null)?.countries;
  if (typeof countries !== 'object' || countries === null) return out;
  for (const [iso, value] of Object.entries(countries)) {
    const id = (value as { mainCityId?: unknown } | null)?.mainCityId;
    if (typeof id === 'string' && id !== '') out[iso] = id;
  }
  return out;
}

/** What the catalog reads of the prelaunch countries file. */
export interface PrelaunchCatalog {
  urlSlugs: Record<string, string>;
  mainCityIds: Record<string, string>;
}

/**
 * SPEC-24: the prelaunch countries file through `read` (the import's source reader or the seed's file read). An
 * absent file (`ENOENT`) → `undefined`: the import then leaves `urlSlug` and `mainPageSlug` as stored. Any other
 * failure (bad JSON, no access) throws an `Error` naming the file, so it is never mistaken for an absent file.
 */
export function prelaunchOf(read: (file: string) => unknown): PrelaunchCatalog | undefined {
  let raw: unknown;
  try {
    raw = read(URL_SLUGS_FILE);
  } catch (err) {
    if ((err as { code?: unknown } | null)?.code === 'ENOENT') return undefined;
    const reason = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    throw new Error(`${URL_SLUGS_FILE}: cannot be read (${reason})`, { cause: err });
  }
  return { urlSlugs: urlSlugsOf(raw), mainCityIds: mainCityIdsOf(raw) };
}

/**
 * Maps the two data files to rows. Sort indices keep the file order (zones, countries, cities, events).
 * `urlSlugs` (SPEC-24): when given, every country gets `urlSlug` — its entry, else its `slug`; when absent,
 * no country has one (the rows then assemble back to `data/countries.json` exactly). `mainCityIds` (SPEC-24 AC-20):
 * when given, a multi-zone country gets `mainPageSlug` — the page slug of its main city (`domain/catalog/zonePages`).
 */
export function fromData(
  schedule: CatalogSchedule,
  countries: CatalogCountries,
  urlSlugs?: Readonly<Record<string, string>>,
  mainCityIds?: Readonly<Record<string, string>>,
): SourceCatalog {
  const rows: SourceRow[] = [];
  const cityRows: SourceRow[] = [];
  const eventRows: SourceRow[] = [];
  let cityIndex = 0;
  for (const zone of schedule.zones) {
    rows.push(
      row('zones', {
        zoneId: zone.id,
        order: zone.order,
        offsetMinutes: zone.offsetMinutes,
        midnightUtc: zone.midnightUtc,
        representativeCityId: zone.representativeCityId,
      }),
    );
    for (const country of zone.countries) {
      for (const city of country.cities) {
        cityRows.push(
          row('cities', {
            cityId: city.id,
            countryIso: country.iso,
            zoneId: zone.id,
            name: { uk: city.name.uk },
            ...(city.landmark ? { landmark: { uk: city.landmark.uk } } : {}),
            celebrationType: city.celebrationType,
            mapPoint: { x: city.mapPoint.x, y: city.mapPoint.y },
            isCountryMain: city.isCountryMain,
            ...(city.pageSlug ? { pageSlug: city.pageSlug } : {}),
            ...(city.regionId ? { regionId: city.regionId } : {}),
            sortIndex: cityIndex,
          }),
        );
        for (const event of city.events) {
          eventRows.push(
            row('events', {
              eventId: event.id,
              cityId: city.id,
              zoneId: zone.id,
              countryIso: country.iso,
              midnightUtc: event.midnightUtc,
              isMainCelebration: event.isMainCelebration,
              type: event.type,
              popularity: event.popularity,
              ...(event.restrained ? { restrainedNote: { uk: event.restrained.note.uk } } : {}),
              slot: 'midnight',
              sortIndex: cityIndex,
            }),
          );
        }
        cityIndex += 1;
      }
    }
  }
  const pages = mainCityIds ? cityPageSlugs(cityRows.map((r) => r.data as unknown as PageCityRow)) : undefined;
  const mainPageSlugOf = (iso: string): string | undefined => {
    const main = mainCityIds?.[iso];
    return main === undefined ? undefined : pages?.city.get(main);
  };
  const countryRows: SourceRow[] = [];
  const traditionRows: SourceRow[] = [];
  let traditionIndex = 0;
  countries.countries.forEach((country, index) => {
    countryRows.push(
      row('countries', {
        iso: country.iso,
        slug: country.slug,
        ...(urlSlugs ? { urlSlug: urlSlugs[country.iso] ?? country.slug } : {}),
        ...(mainPageSlugOf(country.iso) ? { mainPageSlug: mainPageSlugOf(country.iso) } : {}),
        name: { uk: country.name.uk },
        gender: country.gender,
        flagCode: country.flagCode,
        zoneIds: country.zoneIds,
        illustrationId: country.illustrationId,
        howToText: { uk: country.howTo.text },
        gallery: country.howTo.gallery,
        popularity: country.popularity,
        sortIndex: index,
      }),
    );
    for (const t of country.howTo.traditions) {
      traditionRows.push(
        row('traditions', {
          traditionId: `${country.iso}:${t.id}`,
          countryIso: country.iso,
          title: { uk: t.title },
          text: { uk: t.text },
          iconId: t.iconId,
          sortIndex: traditionIndex,
        }),
      );
      traditionIndex += 1;
    }
  });
  return {
    season: { key: schedule.season, generatedAt: schedule.generatedAt, tzdbVersion: schedule.tzdbVersion },
    // Dependency order: zones, countries, cities, events, traditions.
    rows: [...rows, ...countryRows, ...cityRows, ...eventRows, ...traditionRows],
  };
}

/**
 * One cached view of the stored catalog for the server's own jobs (A19-23): the season key, the country index (slug,
 * flag, names) and the Ukrainian city names, read at most every 30 s per process root, one read at a time. The rating
 * service, the rating runner, the event notification subscribers and the `live` / reminder moment rows all derive from
 * it, so they agree on the season and a catalog rule (a country field) lives in one place. Wiring layer (`endpoints/`):
 * the application ring receives plain functions built from it.
 */
import type { StoredCatalog } from '../catalog/ports';
import { processSingleton } from '../platform/singleton';
import { catalogStoreOf, rootDepsOf } from './deps';
import type { Deps } from './types';

export const CATALOG_VIEW_TTL_MS = 30_000;

export interface CatalogCountryView {
  /** Upper-case ISO code. */
  iso: string;
  /** Catalog slug; empty when the row has none. */
  slug: string;
  /** Catalog flag code; empty when the row has none (callers pick their fallback). */
  flagCode: string;
  /** Names by locale (uk/en/es/fr), as in the catalog. */
  name: Readonly<Record<string, string | undefined>>;
}

export interface CatalogView {
  /** Server time of the read. */
  readonly at: number;
  readonly stored: StoredCatalog;
  /** Season key (`2026-27`); empty when the catalog has no season. */
  readonly season: string;
  country(iso: string): CatalogCountryView | undefined;
  /** The Ukrainian name of a city (a plain string name as is); empty when unknown. */
  cityName(cityId: string): string;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
/** A localized catalog field (`{ uk, … }`) or a plain string → the Ukrainian text. */
const ukOf = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'object' && v !== null ? str((v as Record<string, unknown>).uk) : '');

/** Builds the view of one stored catalog (pure; exported for tests). */
export function catalogViewFrom(stored: StoredCatalog, at: number): CatalogView {
  const countries = new Map<string, CatalogCountryView>();
  for (const c of stored.countries) {
    const iso = str(c.iso).toUpperCase();
    if (iso === '') continue;
    const name = typeof c.name === 'object' && c.name !== null ? (c.name as Record<string, string | undefined>) : {};
    countries.set(iso, { iso, slug: str(c.slug), flagCode: str(c.flagCode), name });
  }
  const cities = new Map(stored.cities.map((c) => [str(c.cityId), ukOf(c.name)]));
  return {
    at,
    stored,
    season: stored.season?.key ?? '',
    country: (iso) => countries.get(iso.toUpperCase()),
    cityName: (cityId) => cities.get(cityId) ?? '',
  };
}

type Slot = { view?: CatalogView; reading?: Promise<CatalogView> };
const slots = processSingleton('deps.catalogView', () => new WeakMap<Deps, Slot>());

/** The catalog view of `served`'s process root at server time `now` (cached `CATALOG_VIEW_TTL_MS`). */
export function catalogViewOf(served: Deps, now: number): Promise<CatalogView> {
  const deps = rootDepsOf(served);
  let slot = slots.get(deps);
  if (slot === undefined) slots.set(deps, (slot = {}));
  const own = slot;
  const hit = own.view;
  if (hit !== undefined && now >= hit.at && now - hit.at < CATALOG_VIEW_TTL_MS) return Promise.resolve(hit);
  own.reading ??= catalogStoreOf(deps)
    .read()
    .then((stored) => (own.view = catalogViewFrom(stored, now)))
    .finally(() => {
      own.reading = undefined;
    });
  return own.reading;
}

/**
 * SPEC-24 (D1, AC-20): the page slug of each catalog city, by the site's page rule (`@time2fest/rules/pages`
 * `countryPages`), ring 1: pure, over plain city rows. Shared by the import (`mainPageSlug`) and the server's links
 * (`endpoints/catalogView.ts`), so both resolve a city's page in one place.
 *
 * - A single-zone country has one page without a slug: none of its cities gets one (a stale `pageSlug` is ignored).
 * - A multi-zone country: a city's own `pageSlug`, else its zone's lead slug — the country's main city of the zone
 *   if it has a slug, else the city with the smallest id that has one (deterministic, not row order).
 * - A city whose zone has no slug at all gets none: the caller links to the country's main page (no `cityId`
 *   fallback, which would be a page the site does not build).
 */

export interface PageCityRow {
  cityId: string;
  countryIso: string;
  zoneId: string;
  pageSlug?: string;
  isCountryMain?: boolean;
}

export interface CityPageSlugs {
  /** City id → its page slug (cities of multi-zone countries only). */
  city: ReadonlyMap<string, string>;
  /** `ISO|zoneId` → the zone's lead page slug (multi-zone countries only). */
  zone: ReadonlyMap<string, string>;
  /** Upper-case ISO codes of the countries with more than one zone. */
  multiZone: ReadonlySet<string>;
}

const byLead = (a: PageCityRow, b: PageCityRow): number =>
  Number(b.isCountryMain === true) - Number(a.isCountryMain === true) || (a.cityId < b.cityId ? -1 : a.cityId > b.cityId ? 1 : 0);

/** The page slugs of the cities (see the module note). */
export function cityPageSlugs(cities: readonly PageCityRow[]): CityPageSlugs {
  const byCountry = new Map<string, PageCityRow[]>();
  for (const c of cities) {
    const iso = c.countryIso.toUpperCase();
    if (iso === '' || c.cityId === '') continue;
    const list = byCountry.get(iso) ?? [];
    list.push(c);
    byCountry.set(iso, list);
  }
  const city = new Map<string, string>();
  const zone = new Map<string, string>();
  const multiZone = new Set<string>();
  for (const [iso, own] of byCountry) {
    const zoneIds = new Set(own.map((c) => c.zoneId));
    if (zoneIds.size < 2) continue;
    multiZone.add(iso);
    for (const zoneId of zoneIds) {
      const inZone = own.filter((c) => c.zoneId === zoneId).sort(byLead);
      const lead = inZone.find((c) => c.pageSlug)?.pageSlug;
      if (lead !== undefined) zone.set(`${iso}|${zoneId}`, lead);
      for (const c of inZone) {
        const slug = c.pageSlug || lead;
        if (slug) city.set(c.cityId, slug);
      }
    }
  }
  return { city, zone, multiZone };
}

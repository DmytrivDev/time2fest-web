/**
 * Country and zone page paths of the server's links (SPEC-24 [А8]; AC-20), ring 1: pure.
 *
 * An event links to the page of its zone (US: its region) `/country/<urlSlug>/<pageSlug>/?e=<id>`; a country
 * without zone pages (single zone) to `/country/<urlSlug>/?e=<id>`. A chat reply links to the country base
 * `/country/<urlSlug>/`, which for a multi-zone country is the permanent redirect to its main-zone page (the
 * catalog does not carry the country's main city). `urlSlug` falls back to the catalog `slug`.
 */

/** What a link needs of a catalog country. */
export interface CountryPages {
  /** Catalog slug (fallback of `urlSlug`). */
  slug: string;
  /** URL segment of the country page (SPEC-24); empty or absent → `slug`. */
  urlSlug?: string;
  /** The zone/region page slug of an event of this country; `undefined` → the country page itself. */
  pageSlugOf?(eventId: string): string | undefined;
}

// TODO(SPEC-24 L): replace with `zonePagePath` from `@time2fest/rules` (`packages/rules/src/pages/countryPages.ts`).
export function zonePagePath(urlSlug: string, pageSlug?: string): string {
  return pageSlug ? `/country/${urlSlug}/${pageSlug}/` : `/country/${urlSlug}/`;
}

const urlSlugOf = (c: CountryPages): string => c.urlSlug || c.slug;

/** The event on the page of its zone; `?e=` keeps opening that event. */
export function eventPagePath(c: CountryPages, eventId: string): string {
  return `${zonePagePath(urlSlugOf(c), c.pageSlugOf?.(eventId))}?e=${encodeURIComponent(eventId)}`;
}

/** The country's own address (main-zone page, directly or through its redirect). */
export function countryPagePath(c: CountryPages): string {
  return zonePagePath(urlSlugOf(c));
}

/**
 * Country and zone page paths of the server's links (SPEC-24 [А8]; AC-20), ring 1: pure.
 *
 * An event links to the page of its zone (US: its region) `/country/<urlSlug>/<pageSlug>/?e=<id>`; a country
 * without zone pages (single zone) to `/country/<urlSlug>/?e=<id>`. A chat reply (and any link to a country
 * without an event) goes to the country's main page `/country/<urlSlug>/<mainPageSlug>/`, the base
 * `/country/<urlSlug>/` only for a single-zone country (no `mainPageSlug`). `urlSlug` falls back to `slug`.
 */

import { zonePagePath } from '@time2fest/rules/pages';

/** What a link needs of a catalog country. */
export interface CountryPages {
  /** Catalog slug (fallback of `urlSlug`). */
  slug: string;
  /** URL segment of the country page (SPEC-24); empty or absent → `slug`. */
  urlSlug?: string;
  /** SPEC-24 AC-20: page slug of the country's main page (multi-zone countries only). */
  mainPageSlug?: string;
  /** The zone/region page slug of an event of this country; `undefined` → the country's main page. */
  pageSlugOf?(eventId: string): string | undefined;
}

export { zonePagePath };

const urlSlugOf = (c: CountryPages): string => c.urlSlug || c.slug;

/** The event on the page of its zone; `?e=` keeps opening that event. */
export function eventPagePath(c: CountryPages, eventId: string): string {
  return `${zonePagePath(urlSlugOf(c), c.pageSlugOf?.(eventId) ?? c.mainPageSlug)}?e=${encodeURIComponent(eventId)}`;
}

/** The country's main page: its main-zone page for a multi-zone country, else the country page. */
export function countryPagePath(c: CountryPages): string {
  return zonePagePath(urlSlugOf(c), c.mainPageSlug);
}

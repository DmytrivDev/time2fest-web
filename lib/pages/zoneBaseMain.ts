/**
 * Запасна сторінка основи країни з кількома поясами (`/country/<slug>/`, SPEC-24 AC-8) лише переадресовує на сторінку
 * поясу, тож посилання на неї — порушення AC-18. Перемикач мови з такої сторінки веде на основну сторінку поясу (її
 * canonical), а не на ту саму основу іншою мовою (SPEC-22b, 2026-12-22).
 */
import { getData } from '@/lib/data/load';
import { countryBySlugParam } from '@/lib/i18n/countrySlug';
import { countryPagesOf, hasZonePages, mainPage } from '@/lib/pages/countryPages';

const BASE = /^\/country\/([^/]+)\/$/;

/** Шлях основи країни з поясами → шлях основної сторінки поясу; будь-який інший шлях — без змін. */
export function zoneBaseMain(path: string): string {
  const m = BASE.exec(path);
  if (!m) return path;
  const data = getData();
  const country = data.countriesBySlug.get(countryBySlugParam(m[1]!) ?? '');
  if (!country) return path;
  const pages = countryPagesOf(data, country);
  return hasZonePages(pages) ? (mainPage(pages)?.path ?? path) : path;
}

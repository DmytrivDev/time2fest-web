import type { Country } from '@/lib/data/types';
import { getData } from '@/lib/data/load';
import { countryPageHref, type CountryAt } from '@/lib/pages/countryPages';

/**
 * Сторінка країни (зі скісною рискою в кінці — `trailingSlash: true`). `at` — що саме відкрити (власник 2026-11-10: «щоб
 * перекидало на те, на що клікнув»): `e` — подія → сторінка її міста й пояса (`?e=` лишається), `zone` — пояс → його сторінка,
 * без нічого — основна сторінка. Ніколи не `?zone=` і не основа багатопоясної країни (SPEC-24, AC-17).
 */
export function countryHref(country: Pick<Country, 'slug'> & Partial<Pick<Country, 'iso'>>, at?: CountryAt): string {
  return countryPageHref(getData(), country, at);
}

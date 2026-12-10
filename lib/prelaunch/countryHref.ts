import type { Country } from '@/lib/data/types';
import { countryPageHref, type CountryAt } from '@/lib/pages/countryPages';
import { catalogData } from './pageData';
import { localeHref, splitLocalePath } from './href';
import { COUNTRY_EXTRAS } from './site';

/**
 * Передстартова збірка: стоїть на місці `@/lib/live/countryHref` (`resolveAlias` у `next.config.ts`). Сторінка країни
 * мовного дерева — основна сторінка `/country/<urlSlug>/` (країна з кількома поясами — `/country/<urlSlug>/<сторінка>/`,
 * SPEC-24 AC-17; англійський slug, однаковий для всіх мов) з префіксом мови сторінки; без `?e=`: сторінка країни передстарту
 * трансляцій не відкриває. Подія й пояс обирають сторінку свого міста/поясу. Мова — з адреси поточної сторінки.
 */
export function countryHref(country: Pick<Country, 'slug'> & Partial<Pick<Country, 'iso'>>, at?: CountryAt): string {
  const urlSlug = (country.iso && COUNTRY_EXTRAS[country.iso]?.urlSlug) || country.slug;
  const locale = typeof window === 'undefined' ? splitLocalePath('/').locale : splitLocalePath(window.location.pathname).locale;
  const path = countryPageHref(catalogData(), country, at, urlSlug);
  return localeHref(locale, path.split('?')[0]!);
}

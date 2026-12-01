import type { Country } from '@/lib/data/types';
import { countryPath, localeHref, splitLocalePath } from './href';
import { COUNTRY_EXTRAS } from './site';

/**
 * Передстартова збірка: стоїть на місці `@/lib/live/countryHref` (`resolveAlias` у `next.config.ts`). Сторінка країни
 * мовного дерева — `/country/<urlSlug>/` (англійський slug, однаковий для всіх мов) з префіксом мови сторінки; без
 * `?e=` / `?zone=`: сторінка країни передстарту трансляцій не відкриває. Мова — з адреси поточної сторінки.
 */
export function countryHref(
  country: Pick<Country, 'slug'> & Partial<Pick<Country, 'iso'>>,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- підпис спільного модуля
  _at?: { eventId?: string | null; zoneId?: string | null; sourceId?: string | null },
): string {
  const urlSlug = (country.iso && COUNTRY_EXTRAS[country.iso]?.urlSlug) || country.slug;
  const locale = typeof window === 'undefined' ? splitLocalePath('/').locale : splitLocalePath(window.location.pathname).locale;
  return localeHref(locale, countryPath(urlSlug));
}

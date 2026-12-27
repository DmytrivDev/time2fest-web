/**
 * Підпис штампа (правка власника 2026-12-27, пункт 10) — одне правило для паспорта, плашки «Новий штамп у паспорті», великої
 * листівки, ТВ і «Наступного штампа»:
 * - країна з одним поясом — назва країни («Таїланд»): штамп — за країну, трансляція може бути не лише зі столиці;
 * - країна з кількома поясами — місце: регіон США або місто поясу («Кірітіматі»), як поділено сторінки країн.
 */
import type { Dataset } from '@/lib/data/types';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { countryPagesOf, hasZonePages, pageOfCity, regionOf } from '@/lib/pages/countryPages';

export interface StampPlace {
  /** Головний підпис штампа. */
  title: string;
  country: string;
  /** Підпис — сама країна: рядком нижче її не повторюємо. */
  solo: boolean;
}

export function stampPlace(data: Dataset, eventId: string): StampPlace | undefined {
  const event = data.eventsById.get(eventId);
  const country = event ? data.countriesByIso.get(event.countryIso) : undefined;
  if (!event || !country) return undefined;
  const name = country.name.uk;
  const pages = countryPagesOf(data, country);
  if (!hasZonePages(pages)) return { title: name, country: name, solo: true };
  const region = regionOf(pageOfCity(pages, event.cityId)?.regionId);
  return { title: region?.names[SITE_LOCALE] ?? data.citiesById.get(event.cityId)?.name.uk ?? name, country: name, solo: false };
}

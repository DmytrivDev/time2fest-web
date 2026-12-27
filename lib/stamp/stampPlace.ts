/**
 * Підпис штампа (правка власника 2026-12-27, пункт 10) — одне правило для паспорта, плашки «Новий штамп у паспорті», великої
 * листівки, ТВ і «Наступного штампа»:
 * - країна з одним поясом — назва країни («Таїланд»): штамп — за країну, трансляція може бути не лише зі столиці;
 * - країна з кількома поясами — місто події («Кірітіматі», «Детройт»), те саме, що й на печатці.
 */
import type { Dataset } from '@/lib/data/types';
import { countryPagesOf, hasZonePages } from '@/lib/pages/countryPages';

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
  if (!hasZonePages(countryPagesOf(data, country))) return { title: name, country: name, solo: true };
  return { title: data.citiesById.get(event.cityId)?.name.uk ?? name, country: name, solo: false };
}

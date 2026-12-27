/**
 * Заголовок картки штампа за тим самим правилом, що й підпис штампа (`stampPlace`): країна з одним поясом - «у Франції»,
 * з кількома - місто чи регіон («на Кірітіматі»). Форми з прийменником - ті самі, що на сторінках країн і в наборах.
 */
import inCountryJson from '@/content/prelaunch/in-country.json';
import type { Locale } from '@/i18n/locales';
import type { Dataset } from '@/lib/data/types';
import { countryPagesOf, pageInOf, pageOfCity } from '@/lib/pages/countryPages';
import mainCityInJson from './main-city-in.json';
import { stampPlace } from './stampPlace';

const IN_COUNTRY = inCountryJson as unknown as Record<Locale, Record<string, string>>;
const MAIN_CITY_IN = mainCityInJson.cities as Record<string, Record<Locale, string>>;

export interface StampHeading {
  /** Прийменник («у»); форми немає - порожньо. */
  preposition: string;
  /** Назва в потрібному відмінку («Франції»). */
  place: string;
}

export function stampHeading(data: Dataset, eventId: string, locale: Locale): StampHeading | undefined {
  const event = data.eventsById.get(eventId);
  const country = event ? data.countriesByIso.get(event.countryIso) : undefined;
  const place = stampPlace(data, eventId);
  if (!event || !country || !place) return undefined;
  const page = place.solo ? undefined : pageOfCity(countryPagesOf(data, country), event.cityId);
  const form = place.solo ? IN_COUNTRY[locale][country.iso] : ((page && pageInOf(page, locale)) ?? MAIN_CITY_IN[event.cityId]?.[locale]);
  const m = form ? /^(\S+)\s+(.+)$/.exec(form) : null;
  return m ? { preposition: m[1]!, place: m[2]! } : { preposition: '', place: place.title };
}

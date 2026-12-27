/**
 * Text of a bell item, built on the client from the data the wire carries (SPEC-19 [А2]): message keys under
 * `notif.items.<kind>…` plus ICU params. Names of countries come from the catalog (uk) or `Intl.DisplayNames` (other
 * languages). A country of one page is named by itself (uk: by its city); of several pages - by the place and the country,
 * «New York · United States»: several items of one country differ only by it (owner 2026-12-27).
 * An event missing from the catalog gets the generic text of the kind (no names). Pure: no hooks.
 */
import { getData } from '@/lib/data/load';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { formatClock } from '@/lib/i18n/time';
import { countryPagesOf, pageOfCity, regionOf } from '@/lib/pages/countryPages';
import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';
import type { ScheduledEvent } from '@/lib/data/types';
import type { Locale } from '@/i18n/locales';
import type { Notif, NotifParamsByKind, NotifStream } from '@/lib/api/contracts/notifications';

export interface NotifItemText {
  /** Key prefix of the item under `notif.items`; `title`, `text` and `action` follow. */
  title: string;
  text: string;
  action: string;
  params: Record<string, string | number>;
}

const REFUND_REASONS = ['pass-owned', 'mismatch'];

function countryName(iso: string, locale: string): string {
  const uk = getData().countriesByIso.get(iso)?.name.uk ?? '';
  if (locale === 'uk') return uk;
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(iso.toUpperCase()) || uk;
  } catch {
    return uk;
  }
}

/** The city in `locale`: the catalog of a build (before the night - of a page) holds the names of its own language only. */
function cityName(cityId: string, locale: string): string {
  return IS_PRELAUNCH_BUILD || locale === SITE_LOCALE ? (getData().citiesById.get(cityId)?.name.uk ?? '') : '';
}

/** The place of an event in a country of several pages: the region of the United States or the city; else `''`. */
function placeInCountry(event: ScheduledEvent | undefined, locale: string): string {
  const data = getData();
  const country = event && data.countriesByIso.get(event.countryIso);
  const pages = country ? countryPagesOf(data, country) : [];
  if (!event || pages.length < 2) return '';
  const region = regionOf(pageOfCity(pages, event.cityId)?.regionId);
  if (!region) return cityName(event.cityId, locale);
  // «New York & New Jersey» → «New York»: a region called after its main city goes by the city.
  const name = region.names[locale as Locale] ?? region.names.en;
  const main = cityName(region.mainCityId, locale);
  return main && name.startsWith(main) ? main : name;
}

const isWide = (iso: string): boolean => {
  const country = getData().countriesByIso.get(iso);
  return !!country && countryPagesOf(getData(), country).length > 1;
};
const withCountry = (place: string, country: string): string => (place && place !== country ? `${place} · ${country}` : country);

function keys(prefix: string, titleText = prefix): Pick<NotifItemText, 'title' | 'text' | 'action'> {
  return { title: `${titleText}.title`, text: `${titleText}.text`, action: `${prefix}.action` };
}

/** «Сантьяго: головна трансляція вже йде»: місто поза каталогом сервер називає сам, решту назв знає сайт. */
function streamText(p: NotifParamsByKind['live'], stream: NotifStream, locale: string): NotifItemText {
  const data = getData();
  const country = countryName(p.flagCode, locale);
  const event = data.eventsById.get(p.eventId);
  const own = stream.city?.[locale as keyof NonNullable<NotifStream['city']>];
  const place = isWide(p.flagCode)
    ? withCountry(own || placeInCountry(event, locale), country)
    : own || (locale === 'uk' && event && data.citiesById.get(event.cityId)?.name.uk) || country;
  if (!place || !country) return { ...keys('live', 'live.generic'), params: {} };
  return { ...keys('live', `live.${stream.class}`), params: { place, country, time: formatClock(p.midnight, { locale }) } };
}

export function notifItemText(n: Notif, locale: string): NotifItemText {
  switch (n.kind) {
    case 'live':
      if (n.params.stream) return streamText(n.params, n.params.stream, locale);
    // falls through
    case 'stamp': {
      const data = getData();
      const event = data.eventsById.get(n.params.eventId);
      const country = countryName(n.params.flagCode, locale);
      if (!event || !country) return { ...keys(n.kind, `${n.kind}.generic`), params: {} };
      const place = placeInCountry(event, locale);
      if (place) {
        const label = withCountry(place, country);
        return n.kind === 'live'
          ? { ...keys('live'), text: 'live.main.text', params: { city: label, country, time: formatClock(n.params.midnight, { locale }) } }
          : { ...keys('stamp'), params: { city: cityName(event.cityId, locale) || place, country: label } };
      }
      const city = (locale === 'uk' && data.citiesById.get(event.cityId)?.name.uk) || country;
      const params: Record<string, string | number> = n.kind === 'live' ? { city, country, time: formatClock(n.params.midnight, { locale }) } : { city, country };
      return { ...keys(n.kind), params };
    }
    case 'goal':
      return { ...keys(`goal.${n.params.what}`), params: { count: n.params.count } };
    case 'streak':
      return { ...keys('streak'), params: { count: n.params.count } };
    case 'reply':
      return { ...keys('reply'), params: { nick: n.params.nick, text: n.params.text } };
    case 'pay': {
      const { change, reason } = n.params;
      const k = change === 'refund-started' ? `pay.refund-started.${reason && REFUND_REASONS.includes(reason) ? reason : 'other'}` : `pay.${change}`;
      return { ...keys(k), params: {} };
    }
    case 'account':
      return { ...keys(`account.${n.params.action}`), params: {} };
  }
}

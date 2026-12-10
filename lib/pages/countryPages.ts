/**
 * Сторінки країни на даних сайту (SPEC-24, D1): правило `@time2fest/rules/pages` + міста набору даних, головне місто
 * (`data/prelaunch/countries.json`), порядок і описи регіонів США (`data/prelaunch/regions.json`).
 * `urlSlug` — як у `countryHref`: передстарт і повний сайт — англійський, демо — каталожний (SPEC-25 D5, `urlSlugOf`).
 */
import extrasJson from '@/data/prelaunch/countries.json';
import regionsJson from '@/data/prelaunch/regions.json';
import type { Locale } from '@/i18n/locales';
import type { Country, Dataset } from '@/lib/data/types';
import { urlSlugOf } from '@/lib/i18n/countrySlug';
import { countryPages, type CountryPageModel } from '@time2fest/rules/pages';

export type { CountryPageModel };
export { mainPage, pageBySlug, pageOfCity, pageOfZone, hasZonePages, zonePagePath } from '@time2fest/rules/pages';

type Loc = Record<Locale, string>;
export interface Region {
  id: string;
  zoneId: string;
  order: number;
  mainCityId: string;
  states: string[];
  names: Loc;
  in: Loc;
  splitStates: { code: string; names: Loc; zoneId: string }[];
}

const EXTRAS = (extrasJson as { countries: Record<string, { urlSlug?: string; mainCityId?: string }> }).countries;
const REGIONS = new Map((regionsJson as unknown as { regions: Region[] }).regions.map((r) => [r.id, r]));

/** Регіон США за id. */
export function regionOf(id: string | undefined): Region | undefined {
  return id ? REGIONS.get(id) : undefined;
}

/** Головне місто країни (`data/prelaunch/countries.json`). */
export function mainCityIdOf(iso: string): string | undefined {
  return EXTRAS[iso]?.mainCityId;
}

const cache = new WeakMap<Dataset, Map<string, CountryPageModel[]>>();

/** Сторінки країни в порядку вкладок; `urlSlug` — частина адреси (типово — `urlSlugOf`). */
export function countryPagesOf(
  data: Dataset,
  country: Pick<Country, 'iso' | 'slug'>,
  urlSlug: string = urlSlugOf(country),
): CountryPageModel[] {
  let byIso = cache.get(data);
  if (!byIso) {
    byIso = new Map();
    cache.set(data, byIso);
  }
  const key = `${country.iso}|${urlSlug}`;
  let pages = byIso.get(key);
  if (!pages) {
    pages = countryPages({
      iso: country.iso,
      urlSlug,
      mainCityId: mainCityIdOf(country.iso),
      cities: data.cities.filter((c) => c.countryIso === country.iso),
      zoneOrder: (z) => data.zonesById.get(z)?.midnightMs ?? 0,
      regionOrder: (r) => REGIONS.get(r)?.order,
    });
    byIso.set(key, pages);
  }
  return pages;
}

/**
 * Назва сторінки для вкладки й заголовка: регіон США — назва регіону мовою `locale`, пояс — його головне місто
 * (`cityName` — назва міста мовою сторінки).
 */
export function pageTitleOf(page: CountryPageModel, locale: Locale, cityName: (cityId: string) => string): string {
  const region = regionOf(page.regionId);
  return region ? region.names[locale] : cityName(page.cityIds[0] ?? '');
}

/** Куди веде основа `/country/<urlSlug>/` країни з кількома поясами (повний сайт, AC-8): адреси сторінок за подією й поясом. */
export interface BaseRedirectTargets {
  main: string;
  /** id події → адреса сторінки її міста. */
  events: Record<string, string>;
  /** Пояс → адреса першої сторінки поясу. */
  zones: Record<string, string>;
}

/** Цілі переадресації основи країни: основна сторінка, сторінка кожної події й кожного поясу. */
export function baseRedirectTargets(data: Dataset, pages: readonly CountryPageModel[]): BaseRedirectTargets {
  const main = (pages.find((p) => p.main) ?? pages[0])?.path ?? '/';
  const events: Record<string, string> = {};
  const zones: Record<string, string> = {};
  for (const p of pages) {
    zones[p.zoneId] ??= p.path;
    for (const e of data.events) if (p.cityIds.includes(e.cityId)) events[e.id] = p.path;
  }
  return { main, events, zones };
}

/**
 * Адреса сторінки поясу для рядка запиту основи (`?zone=` / `?e=` [`&s=`]): `e` і `s` лишаються, `zone` зникає; невідоме —
 * основна сторінка (AC-8).
 */
export function baseRedirectHref(search: string, t: BaseRedirectTargets): string {
  const sp = new URLSearchParams(search);
  const e = sp.get('e');
  const s = sp.get('s');
  const zone = sp.get('zone');
  const byEvent = e ? t.events[e] : undefined;
  if (byEvent) {
    const q = new URLSearchParams({ e: e! });
    if (s) q.set('s', s);
    return `${byEvent}?${q.toString()}`;
  }
  return (zone ? t.zones[zone] : undefined) ?? t.main;
}

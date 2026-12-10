/**
 * Сторінки країни на даних сайту (SPEC-24, D1): правило `@time2fest/rules/pages` + міста набору даних, головне місто
 * (`data/prelaunch/countries.json`), порядок і описи регіонів США (`data/prelaunch/regions.json`).
 * `urlSlug` — як у `countryHref`: передстарт і повний сайт — англійський, демо — каталожний (SPEC-25 D5, `urlSlugOf`).
 */
import extrasJson from '@/data/prelaunch/countries.json';
import regionsJson from '@/data/prelaunch/regions.json';
import zoneInJson from '@/data/prelaunch/zone-in.json';
import type { Locale } from '@/i18n/locales';
import type { Country, Dataset } from '@/lib/data/types';
import { urlSlugOf } from '@/lib/i18n/countrySlug';
import { countryPages, type CountryPageModel } from '@time2fest/rules/pages';

export type { CountryPageModel };
import { mainPage, pageOfCity, pageOfZone, zonePagePath } from '@time2fest/rules/pages';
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
const ZONE_IN = (zoneInJson as { cities: Record<string, Loc> }).cities;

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

/**
 * «у <регіоні/місті>» мовою `locale` для заголовка сторінки поясу ([А4] «Новий рік у <місті/регіоні>»): регіон США —
 * `regions.json`, пояс — `zone-in.json` за головним містом сторінки; без форми — `undefined`.
 */
export function pageInOf(page: CountryPageModel, locale: Locale): string | undefined {
  const region = regionOf(page.regionId);
  if (region) return region.in[locale];
  return ZONE_IN[page.cityIds[0] ?? '']?.[locale];
}

/** Куди веде основа `/country/<urlSlug>/` країни з кількома поясами (повний сайт, AC-8): адреси сторінок за подією й поясом. */
export interface BaseRedirectTargets {
  main: string;
  /** id події → адреса сторінки її міста. */
  events: Record<string, string>;
  /** Пояс → адреса першої сторінки поясу. */
  zones: Record<string, string>;
  /** id події → id джерел її ланцюжка (`?s=` лишається лише з них). */
  sources: Record<string, string[]>;
}

/** Цілі переадресації основи країни: основна сторінка, сторінка кожної події й кожного поясу. */
export function baseRedirectTargets(data: Dataset, pages: readonly CountryPageModel[]): BaseRedirectTargets {
  const main = (pages.find((p) => p.main) ?? pages[0])?.path ?? '/';
  const events: Record<string, string> = {};
  const zones: Record<string, string> = {};
  const sources: Record<string, string[]> = {};
  for (const p of pages) {
    zones[p.zoneId] ??= p.path;
    for (const e of data.events)
      if (p.cityIds.includes(e.cityId)) {
        events[e.id] = p.path;
        sources[e.id] = (data.chainsByEventId.get(e.id)?.sources ?? []).map((x) => x.id);
      }
  }
  return { main, events, zones, sources };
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
  const byEvent = e ? ownPath(t.events, e) : undefined;
  if (e && byEvent) {
    const q = new URLSearchParams({ e });
    if (s && ownSources(t, e).includes(s)) q.set('s', s);
    return `${byEvent}?${q.toString()}`;
  }
  return (zone ? ownPath(t.zones, zone) : undefined) ?? t.main;
}

/** Адреса зі словника лише за власним ключем (не `constructor`, `__proto__`) і лише рядок-шлях від кореня. */
function ownPath(dict: Record<string, string>, key: string): string | undefined {
  if (!Object.hasOwn(dict, key)) return undefined;
  const v = dict[key];
  return typeof v === 'string' && v.startsWith('/') && !v.startsWith('//') ? v : undefined;
}

function ownSources(t: BaseRedirectTargets, e: string): readonly string[] {
  return Object.hasOwn(t.sources, e) ? t.sources[e]! : [];
}

/** Що відкрити на сторінці країни: подію (її сторінка), пояс (його сторінка) або нічого (основна сторінка). */
export interface CountryAt {
  eventId?: string | null;
  zoneId?: string | null;
  sourceId?: string | null;
}

/**
 * Адреса сторінки країни для посилання (SPEC-24, AC-17): подія → сторінка її міста, пояс → перша сторінка поясу, інакше
 * основна сторінка; ніколи не `?zone=` і не основа багатопоясної країни. `?e=` (і `&s=`) лишаються — їх читає сторінка.
 * Без `iso` чи без сторінок (країни немає в наборі) — основа `/country/<urlSlug>/`.
 */
export function countryPageHref(
  data: Dataset,
  country: Pick<Country, 'slug'> & Partial<Pick<Country, 'iso'>>,
  at?: CountryAt,
  urlSlug: string = urlSlugOf(country),
): string {
  const pages = country.iso ? countryPagesOf(data, { iso: country.iso, slug: country.slug }, urlSlug) : [];
  const eventId = at?.eventId ?? undefined;
  const event = eventId ? data.events.find((e) => e.id === eventId) : undefined;
  const page =
    (event && pageOfCity(pages, event.cityId)) ||
    (at?.zoneId ? pageOfZone(pages, at.zoneId) : undefined) ||
    mainPage(pages);
  const base = page?.path ?? zonePagePath(urlSlug);
  if (!eventId) return base;
  const s = at?.sourceId ? `&s=${encodeURIComponent(at.sourceId)}` : '';
  return `${base}?e=${encodeURIComponent(eventId)}${s}`;
}

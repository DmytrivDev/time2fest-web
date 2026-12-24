/**
 * Регіони США на мапі поясів (SPEC-24, 2026-12-11): назва регіону мовою сторінки і вікно країни «про регіон».
 * Область регіону — `zonemap.json` (`countries[].region`), дані — `MapCountry.regions` (`buildMapModel`).
 */
import type { Locale } from '@/i18n/locales';
import { regionOf } from '@/lib/pages/countryPages';
import type { MapCountry, MapRegion, MapZone } from './model';

/** Назва регіону мовою `locale` (невідома мова — англійська, далі українська). */
export function regionName(id: string, locale: string): string {
  const r = regionOf(id);
  if (!r) return id;
  return r.names[locale as Locale] ?? r.names.en ?? r.names.uk;
}

/**
 * Країна «про регіон»: місце — назва регіону, місто й події — регіону, трансляції — лише міст регіону, кімната —
 * сторінка регіону. Решта (прапор, традиції, рід назви) — країни.
 */
export function regionCountry(country: MapCountry, region: MapRegion, name: string): MapCountry {
  const { regions: _omit, ...rest } = country;
  void _omit;
  return {
    ...rest,
    place: name,
    city: region.city,
    ...(country.mainCity ? { mainCity: region.city } : {}),
    href: region.href,
    eventIds: region.eventIds,
    streams: (country.streams ?? []).filter((s) => region.cityIds.includes(s.cityId)),
  };
}

/** Картка країни в розгорнутому поясі «Країн»: уся країна або один її регіон (кожен — зі своєю сторінкою). */
export interface CountryCardItem {
  /** Унікальний у поясі ключ: `CA` або `US@texas`. */
  key: string;
  iso: string;
  /** Країна; для регіону — `regionCountry` (місце, місто, події, трансляції й адреса регіону). */
  country: MapCountry;
  regionId?: string;
  /** Перша сторінка поясу: очікувана трансляція поясу — про неї, а не про сусідні регіони (як на сторінці країни). */
  zoneMain: boolean;
}

/** Картки країни в поясі: країна з регіонами (дані каталогу) — картка на кожен регіон, решта — одна (власник 2026-12-24). */
export function countryCardItems(country: MapCountry, locale: string): CountryCardItem[] {
  if (!country.regions?.length) return [{ key: country.iso, iso: country.iso, country, zoneMain: true }];
  return country.regions.map((r, i) => ({
    key: `${country.iso}@${r.id}`,
    iso: country.iso,
    country: regionCountry(country, r, regionName(r.id, locale)),
    regionId: r.id,
    zoneMain: i === 0,
  }));
}

/** Де на мапі регіон: його пояс і країна (`zoneId`, `iso`). */
export function regionIndex(zones: readonly MapZone[]): Map<string, { zoneId: string; iso: string; region: MapRegion }> {
  const m = new Map<string, { zoneId: string; iso: string; region: MapRegion }>();
  for (const z of zones)
    for (const c of z.countries) for (const r of c.regions ?? []) m.set(r.id, { zoneId: z.id, iso: c.iso, region: r });
  return m;
}

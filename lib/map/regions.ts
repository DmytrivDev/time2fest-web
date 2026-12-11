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

/** Де на мапі регіон: його пояс і країна (`zoneId`, `iso`). */
export function regionIndex(zones: readonly MapZone[]): Map<string, { zoneId: string; iso: string; region: MapRegion }> {
  const m = new Map<string, { zoneId: string; iso: string; region: MapRegion }>();
  for (const z of zones)
    for (const c of z.countries) for (const r of c.regions ?? []) m.set(r.id, { zoneId: z.id, iso: c.iso, region: r });
  return m;
}

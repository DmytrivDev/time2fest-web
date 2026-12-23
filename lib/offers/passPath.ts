/**
 * Дані пропозиції пасу «Наступна північ» (дошка `Desk-PassOffer-Next`, рішення власника 2026-11-01):
 * зустрінуті гостем півночі (за штампами, від ранніх до пізніх) і найближчі півночі після «зараз» —
 * по одній події на момент (найпопулярніша), з часом за поясом глядача.
 */
import { getData } from '@/lib/data/load';
import { zoneRepresentative } from '@/lib/prelaunch/zoneRepresentative';
import type { Ms, Stamp } from '@/lib/data/types';

export interface PathPoint {
  eventId: string;
  flagCode: string;
  /** Місто (як у розкладі) — для підпису й зчитувача. */
  city: string;
  midnightMs: Ms;
}

export function metPoints(stamps: readonly Stamp[]): PathPoint[] {
  const data = getData();
  const out: PathPoint[] = [];
  for (const s of stamps) {
    const e = data.eventsById.get(s.eventId);
    if (!e) continue;
    const country = data.countriesByIso.get(e.countryIso);
    out.push({ eventId: e.id, flagCode: country?.flagCode ?? e.countryIso, city: data.citiesById.get(e.cityId)?.name.uk ?? s.cityName, midnightMs: e.midnightMs });
  }
  return out.sort((a, b) => a.midnightMs - b.midnightMs);
}

/** Найближчі `limit` півночей після `now`: на кожен пояс — його обличчя (`zoneRepresentative`). */
export function nextPoints(now: Ms, limit = 3): PathPoint[] {
  const data = getData();
  return data.zones
    .filter((z) => z.midnightMs > now)
    .map((z) => zoneRepresentative(data, z.id))
    .filter((e): e is NonNullable<typeof e> => !!e)
    .sort((a, b) => a.midnightMs - b.midnightMs)
    .slice(0, limit)
    .map((e) => ({
      eventId: e.id,
      flagCode: data.countriesByIso.get(e.countryIso)?.flagCode ?? e.countryIso,
      city: data.citiesById.get(e.cityId)?.name.uk ?? '',
      midnightMs: e.midnightMs,
    }));
}

/** Скільки Нових років ще попереду цієї ночі (моментів після `now`). */
export function remainingMidnights(now: Ms): number {
  return new Set(getData().events.filter((e) => e.midnightMs > now).map((e) => e.midnightMs)).size;
}

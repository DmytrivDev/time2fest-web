/**
 * Назва країни в рядку чату «… зустріла Новий рік». Країна з кількома поясами зустрічає Новий рік кілька разів, тож поруч
 * стоїть головне місто того поясу, де щойно настала північ: «Бразилія (Ріо-де-Жанейро)» (рішення власника 2026-12-28).
 */
import type { Dataset } from '@/lib/data/types';

export function metCountryName(data: Pick<Dataset, 'events' | 'eventsById' | 'citiesById'>, iso: string, name: string, eventIds: readonly string[]): string {
  const now = eventIds.flatMap((id) => {
    const e = data.eventsById.get(id);
    return e?.countryIso === iso ? [e] : [];
  });
  const first = now[0];
  if (!first || !data.events.some((e) => e.countryIso === iso && e.midnightMs !== first.midnightMs)) return name;
  const main = now.reduce((a, b) => (Number(b.isMainCelebration) - Number(a.isMainCelebration) || b.popularity - a.popularity) > 0 ? b : a);
  const city = data.citiesById.get(main.cityId)?.name.uk;
  return city ? `${name} (${city})` : name;
}

/** Сцени відліку для «Обрати трансляцію»: кожна подія цієї півночі, і та, що має трансляцію (рішення власника 2026-12-25). */
import type { Dataset, Ms, ScheduledEvent } from '@/lib/data/types';
import type { StreamRowData } from './countryData';
import { countryHref } from './countryHref';
import { sceneIdOf } from './sceneId';

/** Рядок-«трансляція» сцени: ті самі поля, тож вибір і «+» ідуть звичним шляхом; що це сцена, каже id. */
export function sceneRow(data: Dataset, event: ScheduledEvent): StreamRowData {
  const country = data.countriesByIso.get(event.countryIso);
  return {
    id: sceneIdOf(event.id),
    eventId: event.id,
    countryIso: event.countryIso,
    flagCode: country?.flagCode ?? event.countryIso,
    countryName: country?.name.uk ?? event.countryIso,
    title: data.citiesById.get(event.cityId)?.name.uk ?? country?.name.uk ?? '',
    kind: 'main',
    celebrationType: event.type,
    status: 'possible',
    midnightMs: event.midnightMs,
    href: country ? countryHref(country, { eventId: event.id }) : '/',
    hasReplay: false,
  };
}

/** Спершу країна поточної трансляції, далі за популярністю — як і самі трансляції. */
export function sceneRowsForMidnight(data: Dataset, midnightMs: Ms, countryIso?: string): StreamRowData[] {
  const mine = (e: ScheduledEvent) => Number(e.countryIso === countryIso);
  return data.events
    .filter((e) => e.midnightMs === midnightMs)
    .sort((a, b) => mine(b) - mine(a) || b.popularity - a.popularity || (a.id < b.id ? -1 : 1))
    .map((e) => sceneRow(data, e));
}

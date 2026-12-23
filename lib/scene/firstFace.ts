/**
 * Обличчя першого поясу сезону (UTC+14, Кірітіматі) — одне правило для preload сцени (`FirstSceneEarly`) і рамки плеєра в
 * статичному HTML головної й `/tv/` (2026-12-23): до першої півночі обидві сторінки показують саме його сцену; що буде
 * після, знає лише час, тож тоді рамку ховає скрипт (`firstFrameScript`).
 */
import type { Dataset, ScheduledEvent } from '@/lib/data/types';
import { countryHref } from '@/lib/live/countryHref';
import type { AirPlace } from '@/lib/player/BroadcastController';
import { zoneRepresentative } from '@/lib/prelaunch/zoneRepresentative';

/** Подія-обличчя першого поясу й момент першої півночі сезону; немає поясів — `null`. */
export function firstFace(data: Pick<Dataset, 'zones' | 'events' | 'countriesByIso'>): { event: ScheduledEvent; firstMidnightMs: number } | null {
  const first = [...data.zones].sort((a, b) => a.midnightMs - b.midnightMs)[0];
  const event = first ? zoneRepresentative(data, first.id) : undefined;
  return first && event ? { event, firstMidnightMs: first.midnightMs } : null;
}

/** Рамка плеєра до часу: місце обличчя першого поясу й межа, до якої воно правильне. */
export interface FirstFrame {
  place: AirPlace;
  before: number;
}

export function firstFrame(data: Dataset): FirstFrame | null {
  const f = firstFace(data);
  if (!f) return null;
  const country = data.countriesByIso.get(f.event.countryIso);
  return {
    place: {
      event: f.event,
      city: data.citiesById.get(f.event.cityId),
      country,
      href: country ? countryHref(country, { eventId: f.event.id }) : null,
    },
    before: f.firstMidnightMs,
  };
}

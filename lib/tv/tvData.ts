/**
 * Дані ТВ-режиму (US7) - чисті функції над набором даних області.
 * Таймлайн (рішення власника 2026-12-30) - те саме, що покаже ефір: одне місце на північ, з програми «Усе свято» або з
 * «Мого графіка» (`partyProgram`); перемикач один - «Що показувати». Пояс - у картці поруч із часом.
 */
import type { EventCardItem } from '@/lib/live/eventCards';
import { withStatus } from '@/lib/live/eventCards';
import type { Dataset, Ms } from '@/lib/data/types';
import { utcLabel } from '@/lib/i18n/time';
import { streamRows, type StreamRowData } from '@/lib/live/countryData';
import { eventCard } from '@/lib/live/homeData';
import { pickPartyEvent } from './partyAir';
import { partyStops } from './partyProgram';

export interface TvTimelineItem extends EventCardItem {
  /** «UTC+0» - пояс події. */
  utc: string;
}

/** Картки таймлайну за часом півночі. `mine` - «Мій графік», інакше «Усе свято». */
export function tvTimeline(
  data: Dataset,
  now: Ms,
  schedule: readonly string[],
  { mine = false, facebookConsent = false }: { mine?: boolean; facebookConsent?: boolean } = {},
): TvTimelineItem[] {
  const cards = partyStops(data, mine ? schedule : null).map((stop) => eventCard(data, pickPartyEvent(now, stop, data.chainsByEventId, facebookConsent), now, schedule));
  return withStatus(now, cards).map((it) => {
    const zone = data.zonesById.get(data.eventsById.get(it.id)?.zoneId ?? '');
    return { ...it, utc: zone ? utcLabel(zone.offsetMinutes) : '' };
  });
}

/** «Змінити трансляцію»: трансляції поясу, що йдуть наживо зараз. */
export function zoneLiveRows(data: Dataset, zoneId: string, now: Ms): StreamRowData[] {
  const events = data.events.filter((e) => e.zoneId === zoneId);
  return streamRows(data, events, now).filter((r) => r.status === 'live');
}

/** Сцена відліку: найближча трансляція наживо з наступних поясів (одна підказка «Перемкнути»); `ids` - лише серед «Мого графіка». */
export function nearestLive(data: Dataset, afterMs: Ms, now: Ms, ids: readonly string[] | null = null): StreamRowData | null {
  const events = data.events
    .filter((e) => e.midnightMs > afterMs && (!ids || ids.includes(e.id)))
    .sort((a, b) => a.midnightMs - b.midnightMs || b.popularity - a.popularity);
  for (const e of events) {
    const row = streamRows(data, [e], now).find((r) => r.status === 'live');
    if (row) return row;
  }
  return null;
}

/** «Усе свято: ще 15 поясів · до 14:00»: скільки поясів лишилось і коли настане остання північ. */
export function remainingFest(data: Dataset, now: Ms): { zones: number; endMs: Ms } {
  const zones = data.zones;
  const last = zones[zones.length - 1];
  return { zones: zones.filter((z) => z.midnightMs > now).length, endMs: last?.midnightMs ?? now };
}

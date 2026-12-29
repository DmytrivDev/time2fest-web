/**
 * «Зараз в ефірі» (рішення власника 2026-12-29): усе, що справді йде зараз, по всьому світу - головні святкування, телеканали,
 * вебкамери; окремо - сцени відліку місць, чия північ попереду. У межах виду - найближча північ перша, далі за популярністю.
 * Чисті функції, «зараз» - аргументом.
 */
import type { Dataset, Ms, ScheduledEvent } from '@/lib/data/types';
import { streamRows, type StreamRowData } from './countryData';
import { sceneRow } from './sceneRows';
import { sourceTier } from './sourceRank';

export type OnAirKind = 'main' | 'tv' | 'webcam';
export type OnAirTab = 'all' | OnAirKind | 'scenes';
export type OnAirRow = StreamRowData & { onAirKind: OnAirKind };

export const ON_AIR_KINDS: readonly OnAirKind[] = ['main', 'tv', 'webcam'];

const byNearest = (a: ScheduledEvent, b: ScheduledEvent) => a.midnightMs - b.midnightMs || b.popularity - a.popularity || (a.id < b.id ? -1 : 1);

/** `airEventId` - подія ефіру: її головна трансляція стоїть першою (велике вікно стіни). */
export function onAirRows(data: Dataset, now: Ms, airEventId?: string | null): OnAirRow[] {
  const seen = new Set<string>();
  const rows: OnAirRow[] = [];
  for (const row of streamRows(data, [...data.events].sort(byNearest), now)) {
    if (row.status !== 'live') continue;
    const src = data.chainsByEventId.get(row.eventId)?.sources.find((s) => s.id === row.id);
    if (!src) continue;
    // Одне відео може стояти запасним у кількох місць - у списку воно одне.
    const video = src.videoId ? `${src.platform}:${src.videoId}` : src.id;
    if (seen.has(video)) continue;
    seen.add(video);
    const tier = sourceTier(src);
    rows.push({ ...row, onAirKind: tier === 'celebration' ? 'main' : tier });
  }
  const air = (r: OnAirRow) => Number(r.onAirKind === 'main' && r.eventId === airEventId);
  return ON_AIR_KINDS.flatMap((kind) => rows.filter((r) => r.onAirKind === kind).sort((a, b) => air(b) - air(a)));
}

/** Сцени відліку всіх місць, де Новий рік ще попереду. */
export function onAirScenes(data: Dataset, now: Ms): StreamRowData[] {
  return data.events
    .filter((e) => e.midnightMs > now)
    .sort(byNearest)
    .map((e) => sceneRow(data, e));
}

/**
 * «Зараз в ефірі» (рішення власника 2026-12-29): усе, що справді йде зараз, по всьому світу - головні святкування, телеканали,
 * вебкамери; окремо - сцени відліку місць, чия північ попереду. Порядок - у `onAirRows`.
 * Чисті функції, «зараз» - аргументом.
 */
import { airHandover } from '@time2fest/rules/time';
import type { Dataset, Ms, ScheduledEvent } from '@/lib/data/types';
import { streamRows, type StreamRowData } from './countryData';
import { sceneRow } from './sceneRows';
import { sourceTier } from './sourceRank';

export type OnAirKind = 'main' | 'tv' | 'webcam';
export type OnAirTab = 'all' | OnAirKind | 'scenes';
export type OnAirRow = StreamRowData & { onAirKind: OnAirKind };

export const ON_AIR_KINDS: readonly OnAirKind[] = ['main', 'tv', 'webcam'];

const byNearest = (a: ScheduledEvent, b: ScheduledEvent) => a.midnightMs - b.midnightMs || b.popularity - a.popularity || (a.id < b.id ? -1 : 1);

/**
 * Порядок (рішення власника 2026-12-31): за чергою півночей - спершу все з країн, які зустрічатимуть Новий рік наступними, далі
 * ті, що після них. У межах однієї півночі - святкування, телеканали, вебкамери. Хто вже зустрів, того немає: місце виходить зі
 * списку разом з передачею ефіру на головній (`airHandover`, 5 хв після півночі). `airEventId` - подія ефіру: її головна
 * трансляція стоїть першою у своїй півночі. Спершу - по одній, найкращій, від кожної країни, далі решта.
 */
export function onAirRows(data: Dataset, now: Ms, airEventId?: string | null): OnAirRow[] {
  const last = Math.max(...data.events.map((e) => e.midnightMs));
  const events = data.events.filter((e) => now < airHandover(e.midnightMs, e.midnightMs < last)).sort(byNearest);
  const seen = new Set<string>();
  const rows: OnAirRow[] = [];
  for (const row of streamRows(data, events, now)) {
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
  const rank = (r: OnAirRow) => ON_AIR_KINDS.indexOf(r.onAirKind);
  // Сортування стійке: за рівних лишається порядок `byNearest` (популярніші перші).
  rows.sort((a, b) => a.midnightMs - b.midnightMs || air(b) - air(a) || rank(a) - rank(b));
  // Перша трансляція кожної країни своєї півночі - поперед других і третіх.
  const met = new Set<string>();
  const extra = new Map<string, number>();
  for (const r of rows) {
    const country = `${r.midnightMs}:${data.eventsById.get(r.eventId)?.countryIso}`;
    extra.set(r.id, Number(met.has(country)));
    met.add(country);
  }
  return rows.sort((a, b) => a.midnightMs - b.midnightMs || extra.get(a.id)! - extra.get(b.id)!);
}

/** Сцени відліку всіх місць, де Новий рік ще попереду. */
export function onAirScenes(data: Dataset, now: Ms): StreamRowData[] {
  return data.events
    .filter((e) => e.midnightMs > now)
    .sort(byNearest)
    .map((e) => sceneRow(data, e));
}

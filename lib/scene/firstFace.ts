/**
 * Обличчя першого поясу сезону (UTC+14, Кірітіматі): `/tv/` до свята показує його сцену, і `FirstSceneEarly` просить її
 * картинку одразу. Святковий стан: поки час невідомий, на головній і `/tv/` стоїть скелетон (власник 2026-12-27).
 */
import type { Dataset, ScheduledEvent } from '@/lib/data/types';
import { zoneRepresentative } from '@/lib/prelaunch/zoneRepresentative';

/** Подія-обличчя першого поясу й момент першої півночі сезону; немає поясів — `null`. */
export function firstFace(data: Pick<Dataset, 'zones' | 'events' | 'countriesByIso'>): { event: ScheduledEvent; firstMidnightMs: number } | null {
  const first = [...data.zones].sort((a, b) => a.midnightMs - b.midnightMs)[0];
  const event = first ? zoneRepresentative(data, first.id) : undefined;
  return first && event ? { event, firstMidnightMs: first.midnightMs } : null;
}

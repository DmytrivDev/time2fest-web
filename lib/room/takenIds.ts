/**
 * Що вже показують вікна кімнати: у «Додати» й «Замінити» ці рядки видно, але вони неактивні (рішення власника 2026-12-27:
 * натиск на них запускав відлік скасування, а в кімнаті нічого не мінялось).
 *
 * Вікно-місце (`auto`) до півночі понад 30 хв показує сцену: його трансляцію ще можна обрати — для того самого вікна
 * (`replacing`) чи в «Додати», де вона стає вибором людини. Інше вікно її не прийме — вона неактивна.
 */
import type { Dataset, GuestRoomWindow, Ms } from '@/lib/data/types';
import { placeSourceId } from '@/lib/live/headline';
import { sceneIdOf } from '@/lib/live/sceneId';
import { sceneAheadOfEvent } from '@/lib/player/sceneAhead';

export function takenIds(
  data: Pick<Dataset, 'chainsByEventId'>,
  windows: readonly GuestRoomWindow[],
  now: Ms,
  replacing?: number,
  sceneAhead: (eventId: string, now: Ms) => boolean = sceneAheadOfEvent,
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const w of windows) {
    if (!w.auto) ids.add(w.sourceId);
    else if (sceneAhead(w.eventId, now)) ids.add(sceneIdOf(w.eventId));
    else ids.add(placeSourceId(data.chainsByEventId.get(w.eventId), now, w.sourceId));
    if (replacing !== undefined && w.slot !== replacing) ids.add(w.sourceId);
  }
  return ids;
}

/**
 * Вікно кімнати, де був лише відлік (рішення власника 2026-12-31): через `AIR_AFTER_SCENE` (1 хв) після його півночі вікно
 * переходить до найближчої наступної півночі, якої в кімнаті ще немає: трансляція, якщо вона вже йде, інакше сцена місця.
 * Вікно з трансляцією живе за `windowEnd`. Чиста логіка без React.
 */
import { airHandover } from '@time2fest/rules/time';
import type { Dataset, GuestRoomWindow, Ms } from '@/lib/data/types';
import { airSlots, pickSlotEvent } from '@/lib/engine/currentAirEvent';
import { firstPlayableSource } from '@/lib/engine/sourceStatus';
import { isSceneId, sceneIdOf } from '@/lib/live/sceneId';
import type { RoomTarget } from '@/stores/room';

export function afterScene(now: Ms, w: GuestRoomWindow, windows: readonly GuestRoomWindow[], data: Dataset): RoomTarget | null {
  const event = data.eventsById.get(w.eventId);
  if (!event || now < airHandover(event.midnightMs, true, false)) return null;
  const scene = isSceneId(w.sourceId) || (!!w.auto && !firstPlayableSource(data.chainsByEventId.get(w.eventId), now));
  if (!scene) return null;
  const shown = new Set(windows.map((x) => data.eventsById.get(x.eventId)?.midnightMs));
  for (const slot of airSlots(data)) {
    if (slot.midnightMs <= now || shown.has(slot.midnightMs)) continue;
    const pick = pickSlotEvent(now, slot.events, data.countriesByIso, data.chainsByEventId, slot.faceId);
    if (pick) return { sourceId: pick.source?.id ?? sceneIdOf(pick.event.id), eventId: pick.event.id, auto: true };
  }
  return null;
}

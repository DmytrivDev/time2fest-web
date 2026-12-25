/**
 * Кімната до трансляцій (рішення власника 2026-12-22): у святковому стані порожня кімната, поки наживо нікого, показує
 * у вікнах сцени відліку найближчих поясів (як макет кімнати time2fest.com і сцена плеєра), а не чотири однакові плитки
 * «Зараз ніхто не наживо». Відео тут немає взагалі (жодного плеєра, автозапуску й нічого поверх відео — правила YouTube).
 * Щойно в кімнаті є вікно чи хтось наживо — звичайна кімната.
 */
import type { Dataset, ScheduledEvent } from '@/lib/data/types';
import { zoneRepresentative } from '@/lib/prelaunch/zoneRepresentative';
import type { SlotState } from './parts/RoomSlots';

/** Скільки вікон-сцен: як місткість кімнати (десктоп 4, телефон 2). */
export const PREVIEW_DESKTOP = 4;
export const PREVIEW_PHONE = 2;

/** Чи показувати сцени найближчих поясів замість вільних місць. */
export function showRoomPreview({
  full,
  windows,
  slotState,
  undo,
}: {
  full: boolean;
  windows: number;
  slotState: SlotState;
  undo: boolean;
}): boolean {
  return full && windows === 0 && !undo && (slotState.kind === 'none' || slotState.kind === 'scenes');
}

/** Обличчя (`zoneRepresentative`) `count` найближчих поясів, чия північ ще попереду, — за часом півночі. */
export function previewEvents(
  data: Pick<Dataset, 'zones' | 'events' | 'countriesByIso'>,
  now: number,
  count: number,
): ScheduledEvent[] {
  return [...data.zones]
    .filter((z) => z.midnightMs > now)
    .sort((a, b) => a.midnightMs - b.midnightMs)
    .flatMap((z) => {
      const ev = zoneRepresentative(data, z.id);
      return ev ? [ev] : [];
    })
    .slice(0, count);
}

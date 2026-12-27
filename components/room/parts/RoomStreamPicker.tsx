'use client';

/**
 * «Обрати трансляцію» сторінки кімнати: «Додати» (без `replacing`) і «Замінити це вікно» (`replacing` — слот). Обидва —
 * трансляції й сцени найближчої півночі (`nearestZone`), яким би не був пояс вікна; що вже у вікнах, — неактивне (`takenIds`).
 * Рахує сам за годинником і вікнами: список живе поза сторінкою (колонка чату / шторка) і має встигати за північчю.
 */
import { StreamPicker } from '@/components/live/StreamPicker';
import { canAddToRoom, RoomPageContext } from '@/components/room/hooks/useRoomToggle';
import { useLiveData } from '@/lib/api/hooks/live';
import { streamRows } from '@/lib/live/countryData';
import { sceneIdOf } from '@/lib/live/sceneId';
import { sceneAheadOfEvent } from '@/lib/player/sceneAhead';
import { nearestZone } from '@/lib/room/nearestMidnight';
import { takenIds } from '@/lib/room/takenIds';
import { useNow } from '@/lib/time/TimeProvider';
import { useRoom, type RoomTarget } from '@/stores/room';
import { useMemo } from 'react';

export function RoomStreamPicker({ replacing, onPick, onToggleSchedule }: { replacing?: number; onPick(target: RoomTarget): void; onToggleSchedule(eventId: string): void }) {
  const data = useLiveData();
  const now = useNow({ granularity: 'minute' });
  const { windows } = useRoom();
  const midnightMs = nearestZone(data, now)?.midnightMs ?? now;
  const isReplace = replacing !== undefined;
  const taken = useMemo(() => takenIds(data, windows, now, replacing), [data, windows, now, replacing]);
  // «Додати» — лише те, що йде; що вже у вікні, видно завжди, навіть коли ще очікується.
  const rows = useMemo(
    () =>
      streamRows(data, data.events.filter((e) => e.midnightMs === midnightMs), now).filter((r) =>
        taken.has(r.id) || (isReplace ? canAddToRoom(r.status) : r.status === 'live'),
      ),
    [data, midnightMs, now, isReplace, taken],
  );
  const w = isReplace ? windows.find((x) => x.slot === replacing) : undefined;
  const ctx = useMemo(() => ({ toggle: onPick }), [onPick]);
  return (
    <RoomPageContext.Provider value={ctx}>
      <StreamPicker
        midnightMs={midnightMs}
        countryIso={w ? data.eventsById.get(w.eventId)?.countryIso : undefined}
        currentId={w ? (w.auto && sceneAheadOfEvent(w.eventId, now) ? sceneIdOf(w.eventId) : w.sourceId) : null}
        rows={rows}
        onPick={(row) => onPick({ sourceId: row.id, eventId: row.eventId })}
        onToggleSchedule={onToggleSchedule}
        replacing={isReplace}
        taken={taken}
      />
    </RoomPageContext.Provider>
  );
}

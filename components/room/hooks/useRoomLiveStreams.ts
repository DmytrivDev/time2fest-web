/**
 * Трансляції наживо для «Додати» й вільних місць кімнати.
 * Пояс кімнати — пояс головного вікна (порожня кімната — поточний пояс: найближча північ, що минула не більш як на
 * `HANDOVER_AFTER`). У списку «Додати» й у «Поточних трансляціях» — усі трансляції цього поясу, що йдуть зараз
 * (власник 2026-11-06). Виокремлено з `RoomLive.tsx` (WP-F).
 */
import { useMemo } from 'react';
import type { Dataset, GuestRoomWindow } from '@/lib/data/types';
import { zonePassedHandover } from '@time2fest/rules/time';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { formatClock } from '@/lib/i18n/time';
import { streamRows, type StreamRowData } from '@/lib/live/countryData';
import type { SlotState } from '@/components/room/parts/RoomSlots';

export function useRoomLiveStreams({
  data,
  known,
  now,
  minute,
  main,
  roomWindows,
}: {
  data: Dataset;
  known: boolean;
  now: number;
  minute: number;
  main: GuestRoomWindow | null;
  roomWindows: readonly GuestRoomWindow[];
}) {
  const roomZoneId =
    (main ? data.eventsById.get(main.eventId)?.zoneId : undefined) ??
    (known ? data.zones.find((z) => !zonePassedHandover(now, z.midnightMs))?.id : undefined) ??
    null;
  const liveRows = useMemo(() => {
    if (!known || !roomZoneId) return [] as StreamRowData[];
    const evs = data.events.filter((e) => e.zoneId === roomZoneId);
    return streamRows(data, evs, minute).filter((r) => r.status === 'live');
  }, [data, known, minute, roomZoneId]);
  const inRoomIds = useMemo(() => new Set(roomWindows.map((w) => w.sourceId)), [roomWindows]);
  const freeLive = liveRows.filter((r) => !inRoomIds.has(r.id));

  // «Додати»: північ пояса кімнати; пояс головного вікна вже відсвяткував — наступна (сцени минулої півночі нікому не потрібні).
  const roomMidnight = roomZoneId ? data.zonesById.get(roomZoneId)?.midnightMs : undefined;
  const nextZone = known ? data.zones.find((z) => !zonePassedHandover(now, z.midnightMs)) : undefined;
  const passed = FULL_SITE_BUILD && roomMidnight !== undefined && zonePassedHandover(now, roomMidnight) && !liveRows.length;
  const pickerMidnight = (passed ? nextZone?.midnightMs : undefined) ?? roomMidnight ?? now;

  const slotState: SlotState = useMemo(() => {
    if (freeLive.length > 1)
      return {
        kind: 'live',
        count: freeLive.length,
        flags: [...new Set(freeLive.map((r) => r.flagCode))],
      };
    if (freeLive.length === 1) return { kind: 'one', title: freeLive[0]!.title };
    // Наживо додати нічого, але сцени відліку є завжди, поки попереду північ (2026-12-25).
    if (FULL_SITE_BUILD && nextZone) return { kind: 'scenes' };
    const upcoming = known
      ? data.events
          .filter(
            (e) => e.midnightMs > now && (data.chainsByEventId.get(e.id)?.sources.length ?? 0) > 0,
          )
          .sort((a, b) => a.midnightMs - b.midnightMs)[0]
      : undefined;
    if (liveRows.length > 0)
      return { kind: 'all-in', next: upcoming ? formatClock(upcoming.midnightMs) : null };
    return {
      kind: 'none',
      next: upcoming
        ? {
            title: data.citiesById.get(upcoming.cityId)?.name.uk ?? '',
            time: formatClock(upcoming.midnightMs),
          }
        : null,
    };
  }, [freeLive, liveRows, known, data, now, nextZone]);

  return { roomZoneId, liveRows, slotState, pickerMidnight };
}

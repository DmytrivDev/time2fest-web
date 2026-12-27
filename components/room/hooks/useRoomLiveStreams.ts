/**
 * Трансляції наживо для «Додати» й вільних місць кімнати.
 * Пояс кімнати («Поточні трансляції») — пояс головного вікна, доки його північ не минула; далі й у порожній кімнаті —
 * найближчий. Вільне місце каже про те саме, що пропонує «Додати»: найближчу північ (`nearestZone`, власник 2026-12-27). Виокремлено з `RoomLive.tsx` (WP-F).
 */
import { useMemo } from 'react';
import type { Dataset, GuestRoomWindow } from '@/lib/data/types';
import { zonePassedHandover } from '@time2fest/rules/time';
import { nearestZone } from '@/lib/room/nearestMidnight';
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
  const mainEventId = main?.eventId;
  const { nearest, roomZoneId } = useMemo(() => {
    const near = known ? nearestZone(data, minute) : undefined;
    const own = data.zonesById.get(data.eventsById.get(mainEventId ?? '')?.zoneId ?? '');
    const ownPassed = !!own && known && zonePassedHandover(minute, own.midnightMs);
    return { nearest: near, roomZoneId: (own && !ownPassed ? own : near)?.id ?? null };
  }, [data, known, minute, mainEventId]);
  const liveRows = useMemo(() => {
    if (!known || !roomZoneId) return [] as StreamRowData[];
    const evs = data.events.filter((e) => e.zoneId === roomZoneId);
    return streamRows(data, evs, minute).filter((r) => r.status === 'live');
  }, [data, known, minute, roomZoneId]);
  const inRoomIds = useMemo(() => new Set(roomWindows.map((w) => w.sourceId)), [roomWindows]);
  const offered = useMemo(() => {
    if (!nearest) return [] as StreamRowData[];
    return streamRows(data, data.events.filter((e) => e.zoneId === nearest.id), minute).filter((r) => r.status === 'live');
  }, [data, minute, nearest]);
  const freeLive = offered.filter((r) => !inRoomIds.has(r.id));

  const nextZone = nearest && !zonePassedHandover(now, nearest.midnightMs) ? nearest : undefined;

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
    if (offered.length > 0)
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
  }, [freeLive, offered, known, data, now, nextZone]);

  return { roomZoneId, liveRows, slotState };
}

/**
 * Головний плеєр = спільний PlayerHost у вікні `host`: перше входження (підхоплює те, що грало до кімнати), ланцюг
 * джерел господаря, скидання господаря, коли його вікно прибране. Виокремлено з `RoomLive.tsx` (WP-F).
 */
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import type { Dataset, GuestRoomWindow } from '@/lib/data/types';
import type { useOptionalPlayer, useOptionalPlayerActions } from '@/lib/player/PlayerProvider';
import { placeSourceId } from '@/lib/live/headline';
import { useTimeSource } from '@/lib/time/TimeProvider';
import { useGuestStore } from '@/stores/guest';
import { hostWindow, roomLimit, useRoomStore, type RoomViewport } from '@/stores/room';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { roomChainInput } from '@/components/room/roomShare';
import { playerTarget } from './useRoomToggle';

export function useRoomHostPlayer({
  known,
  data,
  viewport,
  host,
  hostSlot,
  windows,
  player,
  actions,
}: {
  known: boolean;
  data: Dataset;
  viewport: RoomViewport;
  host: GuestRoomWindow | null;
  hostSlot: number | null;
  windows: readonly GuestRoomWindow[];
  player: ReturnType<typeof useOptionalPlayer>;
  actions: ReturnType<typeof useOptionalPlayerActions>;
}) {
  const searchParams = useSearchParams();
  const time = useTimeSource();
  const adoptedRef = useRef(false);
  const playerRef = useRef(player);
  useEffect(() => {
    playerRef.current = player;
  });
  const hostSource = host?.sourceId;
  const hostEvent = host?.eventId;
  const hostAuto = !!host?.auto;
  useEffect(() => {
    if (!known || !actions) return;
    if (!adoptedRef.current) {
      adoptedRef.current = true;
      const p = playerRef.current;
      const sel = p?.selection;
      const main = FULL_SITE_BUILD
        ? playerTarget(p)
        : p?.eventId && sel && sel.kind !== 'countdown-scene'
          ? { sourceId: sel.source.id, eventId: p.eventId }
          : null;
      if (!searchParams?.get('w') && main) {
        useRoomStore.getState().adoptMain(main, viewport);
        useRoomStore.getState().setHostSlot(null);
      }
    }
    const st = useGuestStore.getState().room.windows;
    const hs = useRoomStore.getState().hostSlot;
    const h = hostWindow(st.slice(0, roomLimit(viewport)), hs);
    if (h) actions.setChain(roomChainInput(data, h.eventId, h.auto ? placeSourceId(data.chainsByEventId.get(h.eventId), time.now(), h.sourceId) : h.sourceId, h.auto));
    else if (st.length) actions.setChain(null); // самі сцени — плеєра в кімнаті немає
  }, [known, actions, data, viewport, hostEvent, hostSource, hostAuto, hostSlot, searchParams, time]);

  // Вікно-господар прибране → господарем стає перше вікно.
  useEffect(() => {
    if (hostSlot !== null && !windows.some((w) => w.slot === hostSlot))
      useRoomStore.getState().setHostSlot(null);
  }, [hostSlot, windows]);
}

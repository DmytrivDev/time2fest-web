/**
 * Вибір трансляції в кімнаті: «Додати» (на місці чату / шторка), «+» на картці, «Що замінити?» для повної кімнати.
 * Виокремлено з `RoomLive.tsx` (WP-F).
 */
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef } from 'react';
import { StreamPicker } from '@/components/live/StreamPicker';
import type { useOfferWindows } from '@/components/offers/useOfferWindows';
import { useAnnounce } from '@/components/primitives/a11y/LiveAnnouncer';
import { useOverlay } from '@/components/shell/OverlayManager';
import type { Dataset, GuestRoomWindow } from '@/lib/data/types';
import { cityOf } from '@/lib/live/cityOf';
import { streamRows, type StreamRowData } from '@/lib/live/countryData';
import { sceneIdOf } from '@/lib/live/sceneId';
import { sceneAheadOfEvent } from '@/lib/player/sceneAhead';
import { thumbOf } from '@/lib/live/thumb';
import { currentSchedule } from '@/lib/api/hooks/auth';
import { posOf, useRoomStore, type RoomTarget, type RoomViewport } from '@/stores/room';
import { RoomReplacePanel } from '@/components/room/parts/RoomReplacePanel';
import { flagOf } from '@/components/room/roomShare';
import { REPLACE_ID } from './useRoomActions';
import { canAddToRoom, RoomPageContext } from './useRoomToggle';

const PICKER_ID = 'O-ROOM-ADD';

export function useRoomPicker({
  windows,
  soundSlot,
  soundLive,
  viewport,
  phone,
  limit,
  data,
  now,
  liveRows,
  pickerMidnight,
  passWindows,
  titleOf,
  remove,
  replaceInto,
}: {
  windows: readonly GuestRoomWindow[];
  soundSlot: number | null;
  soundLive: boolean;
  viewport: RoomViewport;
  phone: boolean;
  limit: number;
  data: Dataset;
  now: number;
  liveRows: readonly StreamRowData[];
  /** Північ, чиї трансляції й сцени пропонує «Додати». */
  pickerMidnight: number;
  passWindows: ReturnType<typeof useOfferWindows>;
  titleOf: (w: Pick<GuestRoomWindow, 'eventId' | 'sourceId'>) => string;
  remove: (slot: number) => void;
  replaceInto: (slot: number, picked?: RoomTarget) => void;
}) {
  const t = useTranslations('room.page');
  const tWin = useTranslations('room.window');
  const announce = useAnnounce();
  const overlay = useOverlay();
  const { pickTarget } = useRoomStore();

  const add = useCallback(
    (target: RoomTarget) => {
      const res = useRoomStore.getState().add(target, viewport);
      if (res === 'added') {
        overlay.close(PICKER_ID);
        announce(t('added', { city: cityOf(titleOf(target)) }));
      }
    },
    [viewport, overlay, announce, t, titleOf],
  );

  // «+» на картці: є — прибрати; немає — додати (повна → «Що замінити?»).
  const toggleFromCard = useCallback(
    (target: RoomTarget) => {
      const w = windows.find((x) => x.sourceId === target.sourceId);
      if (w) remove(w.slot);
      else add(target);
    },
    [windows, remove, add],
  );

  // ── Вибір трансляції (на місці чату / шторка) ──
  const openPicker = useCallback(() => {
    overlay.open({
      id: PICKER_ID,
      kind: 'accent',
      chrome: 'board',
      title: t('addTitle'),
      description: t('addSub', { count: windows.length, limit }),
      // Вікно рендериться поза сторінкою (колонка чату / шторка) — контекст кімнати передаємо явно.
      content: (
        <RoomPageContext.Provider value={{ toggle: (target: RoomTarget) => add(target) }}>
          <StreamPicker
            midnightMs={pickerMidnight}
            currentId={null}
            rows={liveRows}
            onPick={(row) => add({ sourceId: row.id, eventId: row.eventId })}
            onAddToRoom={(row: StreamRowData) => add({ sourceId: row.id, eventId: row.eventId })}
            onToggleSchedule={(id) =>
              passWindows.requestSchedule(id, !currentSchedule().includes(id))
            }
          />
        </RoomPageContext.Provider>
      ),
    });
  }, [overlay, t, windows.length, limit, pickerMidnight, liveRows, add, passWindows]);

  // «Замінити це вікно» (рішення власника 2026-12-25): той самий вибір для одного вікна — трансляції й сцени його півночі,
  // тож вікно перемикається між трансляцією й сценою, не чіпаючи решти.
  const openWindowPicker = useCallback(
    (slot: number) => {
      const w = windows.find((x) => x.slot === slot);
      const midnightMs = w && data.eventsById.get(w.eventId)?.midnightMs;
      if (!w || !midnightMs) return;
      const pick = (target: RoomTarget) => {
        overlay.close(PICKER_ID);
        replaceInto(slot, target);
      };
      overlay.open({
        id: PICKER_ID,
        kind: 'accent',
        chrome: 'board',
        title: tWin('replace'),
        description: titleOf(w),
        content: (
          <RoomPageContext.Provider value={{ toggle: pick }}>
            <StreamPicker
              midnightMs={midnightMs}
              countryIso={data.eventsById.get(w.eventId)?.countryIso}
              currentId={w.auto && sceneAheadOfEvent(w.eventId, now) ? sceneIdOf(w.eventId) : w.sourceId}
              rows={streamRows(data, data.events.filter((e) => e.midnightMs === midnightMs), now).filter((r) => canAddToRoom(r.status))}
              onPick={(row) => pick({ sourceId: row.id, eventId: row.eventId })}
              onToggleSchedule={(id) => passWindows.requestSchedule(id, !currentSchedule().includes(id))}
              replacing
            />
          </RoomPageContext.Provider>
        ),
      });
    },
    [windows, data, now, overlay, replaceInto, tWin, titleOf, passWindows],
  );

  // Кімната повна → «Що замінити?» (одне місце для вибору).
  useEffect(() => {
    if (!pickTarget) {
      if (overlay.current?.id === REPLACE_ID) overlay.close(REPLACE_ID);
      return;
    }
    overlay.open({
      id: REPLACE_ID,
      kind: 'accent',
      chrome: 'board',
      title: t('replaceTitle'),
      description: phone ? t('replaceSubPhone') : t('replaceSub'),
      content: (
        <RoomReplacePanel
          phone={phone}
          adding={{
            title: titleOf(pickTarget),
            flagCode: flagOf(data, pickTarget.eventId),
            thumb: thumbOf({ id: pickTarget.sourceId, eventId: pickTarget.eventId }),
          }}
          windows={windows.map((w, i) => ({
            slot: w.slot,
            position: posOf(w, i) + 1,
            title: titleOf(w),
            flagCode: flagOf(data, w.eventId),
            thumb: thumbOf({ id: w.sourceId, eventId: w.eventId }),
            hasSound: w.slot === soundSlot && soundLive,
          }))}
          onPick={(slot) => replaceInto(slot)}
          onCancel={() => useRoomStore.getState().cancelPick()}
        />
      ),
    });
    // вміст оновлюємо, коли змінюється, що замінюємо й чим
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickTarget, windows, soundSlot, soundLive, phone]);
  // Закрили вікно «Що замінити?» (×, інше вікно) — заміну скасовано.
  const overlayId = overlay.current?.id ?? null;
  const prevOverlayId = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevOverlayId.current;
    prevOverlayId.current = overlayId;
    if (prev === REPLACE_ID && overlayId !== REPLACE_ID && useRoomStore.getState().pickTarget) {
      useRoomStore.getState().cancelPick();
    }
  }, [overlayId]);

  return { add, toggleFromCard, openPicker, openWindowPicker };
}

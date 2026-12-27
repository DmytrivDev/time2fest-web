/**
 * Вибір трансляції в кімнаті: «Додати» (на місці чату / шторка), «+» на картці, «Що замінити?» для повної кімнати.
 * Виокремлено з `RoomLive.tsx` (WP-F).
 */
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef } from 'react';
import type { useOfferWindows } from '@/components/offers/useOfferWindows';
import { useAnnounce } from '@/components/primitives/a11y/LiveAnnouncer';
import { useOverlay } from '@/components/shell/OverlayManager';
import type { Dataset, GuestRoomWindow } from '@/lib/data/types';
import { cityOf } from '@/lib/live/cityOf';
import { windowThumb } from '@/lib/live/thumb';
import { currentSchedule } from '@/lib/api/hooks/auth';
import { posOf, useRoomStore, type RoomTarget, type RoomViewport } from '@/stores/room';
import { RoomStreamPicker } from '@/components/room/parts/RoomStreamPicker';
import { RoomReplacePanel } from '@/components/room/parts/RoomReplacePanel';
import { flagOf } from '@/components/room/roomShare';
import { REPLACE_ID } from './useRoomActions';

const PICKER_ID = 'O-ROOM-ADD';

export function useRoomPicker({
  windows,
  soundSlot,
  soundLive,
  viewport,
  phone,
  limit,
  data,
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
      if (res === 'full') return;
      overlay.close(PICKER_ID);
      if (res === 'added') {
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

  const { requestSchedule } = passWindows;
  const toggleSchedule = useCallback((id: string) => void requestSchedule(id, !currentSchedule().includes(id)), [requestSchedule]);

  // ── Вибір трансляції (на місці чату / шторка) ──
  const openPicker = useCallback(() => {
    overlay.open({
      id: PICKER_ID,
      kind: 'accent',
      chrome: 'board',
      title: t('addTitle'),
      description: t('addSub', { count: windows.length, limit }),
      content: <RoomStreamPicker onPick={add} onToggleSchedule={toggleSchedule} />,
    });
  }, [overlay, t, windows.length, limit, add, toggleSchedule]);

  // «Замінити це вікно» (рішення власника 2026-12-25): той самий вибір для одного вікна, не чіпаючи решти.
  const openWindowPicker = useCallback(
    (slot: number) => {
      const w = windows.find((x) => x.slot === slot);
      if (!w) return;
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
        content: <RoomStreamPicker replacing={slot} onPick={pick} onToggleSchedule={toggleSchedule} />,
      });
    },
    [windows, overlay, replaceInto, tWin, titleOf, toggleSchedule],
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
            thumb: windowThumb({ id: pickTarget.sourceId, eventId: pickTarget.eventId }),
          }}
          windows={windows.map((w, i) => ({
            slot: w.slot,
            position: posOf(w, i) + 1,
            title: titleOf(w),
            flagCode: flagOf(data, w.eventId),
            thumb: windowThumb({ id: w.sourceId, eventId: w.eventId }),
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

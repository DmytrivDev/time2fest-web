/**
 * «+» у кімнату перегляду (дошка `Desk-Room-Plus-2`, рішення власника 2026-11-05).
 * Десктоп: «+» додає трансляцію у вікна кімнати без переходу (картка отримує ✓), повторний натиск — прибирає; що
 * зібрано — у панелі кімнати знизу колонки (`RoomTray`). Порожня кімната починається з того, що грає зараз.
 * Кімната повна — «+» пропонує заміну (`RoomAddSheet` на місці чату; у списку — під рядком), рішення власника 2026-12-27.
 * Телефон: «+» відкриває підтвердження під рядком (`RoomAddConfirm`), «Відкрити кімнату» — додати й перейти.
 * «+» — лише на трансляціях наживо (кімната показує тільки відео), і не на тій, що вже грає.
 */
import { useTranslations } from 'next-intl';
import { createContext, createElement, useCallback } from 'react';
import { RoomAddSheet } from '@/components/live/RoomAddConfirm';
import { useOverlay } from '@/components/shell/OverlayManager';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { sceneIdOf } from '@/lib/live/sceneId';
import { useOptionalPlayer, type PlayerState } from '@/lib/player/PlayerProvider';
import { useGuestStore } from '@/stores/guest';
import { ROOM_LIMIT, useRoomStore, type RoomTarget } from '@/stores/room';
import { openRoomTray } from '@/components/room/RoomTray';

/**
 * Сторінка кімнати перегляду: «+» на картках («Поточні трансляції») додає вікно одразу — і на телефоні (без
 * підтвердження під карткою), а коли кімната повна, кімната відкриває «Що замінити?». ✓ — уже у вікні.
 */
export const RoomPageContext = createContext<{ toggle(target: RoomTarget): void } | null>(null);

/**
 * Що показує плеєр, як вікно кімнати (святковий стан): обрана сцена — сцена; обрана трансляція — вона; те, що вибрав
 * сайт, — місце (`auto`), навіть поки на екрані сцена й трансляція ще чекає своїх 30 хвилин. Місце без трансляцій — нічого.
 */
export function playerTarget(player: PlayerState | null | undefined): RoomTarget | null {
  const sel = player?.selection;
  if (!player?.eventId || !sel) return null;
  if (player.scene) return { sourceId: sceneIdOf(player.eventId), eventId: player.eventId };
  const sourceId = sel.kind === 'countdown-scene' ? player.heldSourceId : sel.source.id;
  if (!sourceId) return null;
  return { sourceId, eventId: player.eventId, ...(player.explicit ? {} : { auto: true as const }) };
}

/** Що зараз грає головний плеєр сторінки (перше вікно порожньої кімнати). */
export function usePlayingTarget(): RoomTarget | null {
  const player = useOptionalPlayer();
  const sel = player?.selection;
  if (FULL_SITE_BUILD) return playerTarget(player);
  return player?.eventId && sel?.kind === 'source'
    ? { sourceId: sel.source.id, eventId: player.eventId }
    : null;
}

const SHEET_ID = 'O-ROOM-ADD-FULL';

export interface RoomToggle {
  /** Ця трансляція вже у вікнах кімнати. */
  has(sourceId: string): boolean;
  /** Кімната повна (4 вікна на десктопі): «+» пропонує заміну вікна. */
  full: boolean;
  toggle(target: RoomTarget): void;
}

export function useRoomToggle(main?: RoomTarget | null): RoomToggle {
  const windows = useGuestStore((s) => s.room.windows);
  const add = useRoomStore((s) => s.add);
  const remove = useRoomStore((s) => s.remove);
  const playing = usePlayingTarget();
  const seed = main === undefined ? playing : main;
  const has = useCallback(
    (sourceId: string) => windows.some((w) => w.sourceId === sourceId),
    [windows],
  );
  const overlay = useOverlay();
  const t = useTranslations('country.streams.confirm');
  const toggle = useCallback(
    (target: RoomTarget) => {
      const w = windows.find((x) => x.sourceId === target.sourceId);
      if (w) remove(w.slot);
      else if (windows.length >= ROOM_LIMIT.desktop)
        overlay.open({
          id: SHEET_ID,
          kind: 'accent',
          chrome: 'board',
          title: t('title'),
          description: t('metaCount', { count: windows.length, limit: ROOM_LIMIT.desktop }),
          content: createElement(RoomAddSheet, { target, onClose: () => overlay.close(SHEET_ID) }),
        });
      else {
        add(target, 'desktop', seed);
        openRoomTray();
      }
    },
    [windows, add, remove, seed, overlay, t],
  );
  return { has, full: windows.length >= ROOM_LIMIT.desktop, toggle };
}

/**
 * Чи рядок можна додати в кімнату: наживо або очікується (правка власника 2026-11-11: у вікні — заглушка
 * «Трансляція очікується», відео стартує саме).
 */
export function canAddToRoom(status: string | undefined): boolean {
  return status === 'live' || status === 'expected';
}

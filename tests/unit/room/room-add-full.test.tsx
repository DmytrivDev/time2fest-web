/** Кімната повна: «+» показує, яке вікно замінюється, замінює саме його, і кімната відкривається з цими вікнами (власник 2026-12-27). */
import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomAddConfirm } from '@/components/live/RoomAddConfirm';
import { RoomStreamPicker } from '@/components/room/parts/RoomStreamPicker';
import { useGuestStore } from '@/stores/guest';
import { defaultReplaceSlot, hostWindow, useRoomStore } from '@/stores/room';
import { renderWithApp } from '../_support/render';

vi.mock('next/navigation', async (orig) => ({ ...(await orig<object>()), useRouter: () => ({ push: vi.fn() }) }));

const L1 = { sourceId: 'src_london_1', eventId: 'evt_london_2027' };
const L2 = { sourceId: 'src_london_2', eventId: 'evt_london_2027' };
const L3 = { sourceId: 'src_london_3', eventId: 'evt_london_2027' };
const P1 = { sourceId: 'src_paris_1', eventId: 'evt_paris_2027' };
const P2 = { sourceId: 'src_paris_2', eventId: 'evt_paris_2027' };
const NEW = { id: P2.sourceId, eventId: P2.eventId, title: 'Нова' };
const store = () => useRoomStore.getState();
const room = () => useGuestStore.getState().room;
const ids = () => room().windows.map((w) => w.sourceId);
const screenIs = (phone: boolean) =>
  vi.stubGlobal('matchMedia', vi.fn((q: string) => ({ matches: phone && q.includes('max-width: 767'), addEventListener: () => {}, removeEventListener: () => {} })));

beforeEach(() => {
  store().resetSession();
  useGuestStore.getState().setRoomWindows([]);
  useGuestStore.getState().setSoundSlot(null);
});

describe('повна кімната', () => {
  it('телефон: замінюється друге вікно, і вхід у кімнату його не викидає', () => {
    screenIs(true);
    store().add(L1, 'phone');
    store().add(L2, 'phone');
    const onConfirm = vi.fn(() => store().keepBuilt());
    renderWithApp(<RoomAddConfirm row={NEW} onConfirm={onConfirm} onCancel={() => {}} />);
    expect(document.querySelector('[data-room-replaces]')?.getAttribute('data-room-replaces')).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Відкрити кімнату' }));
    expect(ids()).toEqual([L1.sourceId, P2.sourceId]);
    // Плеєр сайту тим часом грає третю трансляцію: зібрана кімната лишається такою, як була в підтвердженні.
    store().enter(P1, 'phone');
    expect(ids()).toEqual([L1.sourceId, P2.sourceId]);
    expect(store().asBuilt).toBe(false);
  });

  it('комп’ютер, 4 вікна: можна вибрати інше вікно', () => {
    screenIs(false);
    for (const x of [L1, L2, L3, P1]) store().add(x, 'desktop');
    renderWithApp(<RoomAddConfirm row={NEW} onConfirm={() => {}} onCancel={() => {}} />);
    const tiles = screen.getAllByRole('radio');
    expect(tiles).toHaveLength(4);
    expect(tiles[3]).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(tiles[1]!);
    fireEvent.click(screen.getByRole('button', { name: 'Відкрити кімнату' }));
    expect(ids()).toEqual([L1.sourceId, P2.sourceId, L3.sourceId, P1.sourceId]);
  });

  it('вікно зі звуком саме не замінюється', () => {
    const windows = [{ slot: 0, ...L1 }, { slot: 1, ...L2 }];
    expect(defaultReplaceSlot({ windows, soundSlot: 1 })).toBe(0);
    expect(defaultReplaceSlot({ windows, soundSlot: 0 })).toBe(1);
  });
});

describe('вхід у кімнату', () => {
  it('зібрана кімната: плеєр сідає у вікно, де це вже стоїть, місця не міняються', () => {
    store().add(L1, 'desktop');
    store().add(L2, 'desktop');
    store().keepBuilt();
    store().enter(L2, 'desktop');
    expect(ids()).toEqual([L1.sourceId, L2.sourceId]);
    expect(hostWindow(room().windows, store().hostSlot)?.sourceId).toBe(L2.sourceId);
  });

  it('звичайний вхід — як був: те, що грає, стає першим', () => {
    store().add(L1, 'desktop');
    store().enter(P1, 'desktop');
    expect(ids()[0]).toBe(P1.sourceId);
  });
});

describe('«Додати трансляцію»', () => {
  it('що вже у вікні, видно, але неактивне — навіть коли ще очікується', () => {
    store().add(P1, 'desktop');
    // 23:45 у Парижі: Ейфелева вежа починається за п'ять хвилин, решта вже йде.
    renderWithApp(<RoomStreamPicker onPick={() => {}} onToggleSchedule={() => {}} />, '2026-12-31T22:45:00Z');
    expect(document.querySelector('[data-source="src_paris_1"]')).toBeDisabled();
    expect(document.querySelector('[data-source="src_paris_2"]')).toBeEnabled();
  });
});

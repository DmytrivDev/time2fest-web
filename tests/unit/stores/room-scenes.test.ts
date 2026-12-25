// @vitest-environment jsdom
/** Сцени й вікна-місця в кімнаті (рішення власника 2026-12-25): звук, господар плеєра, перемикання, посилання. */
import { beforeEach, describe, expect, it } from 'vitest';
import { parseRoomShare, roomShareUrl } from '@/components/room/roomShare';
import { playerTarget } from '@/components/room/hooks/useRoomToggle';
import { getData } from '@/lib/data/load';
import { sceneIdOf } from '@/lib/live/sceneId';
import { useGuestStore } from '@/stores/guest';
import { hostWindow, useRoomStore } from '@/stores/room';

const L = { sourceId: 'src_london_1', eventId: 'evt_london_2027' };
const L2 = { sourceId: 'src_london_2', eventId: 'evt_london_2027' };
const S = { sourceId: sceneIdOf('evt_paris_2027'), eventId: 'evt_paris_2027' };
const S2 = { sourceId: sceneIdOf('evt_dubai_2027'), eventId: 'evt_dubai_2027' };
const store = () => useRoomStore.getState();
const room = () => useGuestStore.getState().room;
const host = () => hostWindow(room().windows, store().hostSlot);

beforeEach(() => {
  store().resetSession();
  useGuestStore.getState().setRoomWindows([]);
  useGuestStore.getState().setSoundSlot(null);
});

describe('вікно-сцена', () => {
  it('самі сцени — звуку й плеєра немає; перша трансляція бере їх', () => {
    store().add(S, 'desktop');
    store().add(S2, 'desktop');
    expect(room().soundSlot).toBeNull();
    expect(host()).toBeNull();
    store().setSound(0);
    expect(room().soundSlot).toBeNull();
    store().add(L, 'desktop');
    expect(room().soundSlot).toBe(2);
    expect(host()?.slot).toBe(2);
  });

  it('трансляція → сцена в головному вікні: плеєр не переїздить у сусіднє вікно (не перезапускає його)', () => {
    store().add(L, 'desktop');
    store().add(L2, 'desktop');
    store().replace(0, S);
    expect(room().windows.map((w) => w.sourceId)).toEqual([S.sourceId, L2.sourceId]);
    expect(host()).toBeNull();
    expect(room().soundSlot).toBe(1);
    store().replace(0, L);
    expect(host()?.slot).toBe(0);
  });

  it('трансляція на місці сцени перед плеєром: господар лишається у своєму вікні', () => {
    store().add(S, 'desktop');
    store().add(L, 'desktop');
    expect(host()?.slot).toBe(1);
    store().replace(0, L2);
    expect(host()?.slot).toBe(1);
    expect(store().started).toContain(0);
  });

  it('прибрати й повернути, перенести — як звичайне вікно', () => {
    store().add(L, 'desktop');
    store().add(S, 'desktop');
    const win = room().windows[1]!;
    store().remove(1);
    store().restore(win, 1, 'desktop', false);
    store().move(1, 0);
    expect(room().windows.map((w) => w.sourceId)).toEqual([S.sourceId, L.sourceId]);
  });
});

describe('вікно-місце', () => {
  it('обрана та сама трансляція знімає позначку місця', () => {
    store().add({ ...L, auto: true }, 'desktop');
    expect(room().windows[0]!.auto).toBe(true);
    store().add(L, 'desktop');
    expect(room().windows).toHaveLength(1);
    expect(room().windows[0]!.auto).toBeUndefined();
  });

  it('що показує плеєр — вікном: вибір сайту — місце, вибір людини — трансляція чи сцена', () => {
    const base = { eventId: L.eventId, selection: { kind: 'countdown-scene' } } as never as Parameters<typeof playerTarget>[0] & object;
    expect(playerTarget({ ...base, heldSourceId: L.sourceId })).toEqual({ ...L, auto: true });
    expect(playerTarget({ ...base, scene: true })).toEqual({ sourceId: sceneIdOf(L.eventId), eventId: L.eventId });
    expect(playerTarget(base)).toBeNull();
  });
});

it('посилання: сцени й місця доходять до друга на тих самих місцях; невідома сцена пропускається', () => {
  const url = roomShareUrl([{ slot: 0, pos: 0, ...S }, { slot: 1, pos: 2, ...L, auto: true }, { slot: 2, pos: 3, ...L2 }], 'https://x.test');
  const list = parseRoomShare(new URL(url).searchParams.get('w')!, getData());
  expect(list.map((w) => [w.pos, w.sourceId, w.auto])).toEqual([[0, S.sourceId, undefined], [2, L.sourceId, true], [3, L2.sourceId, undefined]]);
  expect(parseRoomShare('scene:evt_nowhere', getData())).toEqual([]);
});

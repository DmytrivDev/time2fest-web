/** Порожня кімната до трансляцій (святковий стан, 2026-12-22): сцени найближчих поясів замість плиток «ніхто не наживо». */
import { describe, expect, it } from 'vitest';
import { getData } from '@/lib/data/load';
import { previewEvents, showRoomPreview } from '@/components/room/roomPreview';

const none = { kind: 'none', next: null } as const;

describe('showRoomPreview', () => {
  it('святковий стан, порожня кімната, наживо нікого — сцени', () => {
    expect(showRoomPreview({ full: true, windows: 0, slotState: none, undo: false })).toBe(true);
  });
  it('демо, вікно в кімнаті, хтось наживо чи плитка «Повернути» — звичайна кімната', () => {
    expect(showRoomPreview({ full: false, windows: 0, slotState: none, undo: false })).toBe(false);
    expect(showRoomPreview({ full: true, windows: 1, slotState: none, undo: false })).toBe(false);
    expect(showRoomPreview({ full: true, windows: 0, slotState: { kind: 'live', count: 2, flags: [] }, undo: false })).toBe(false);
    expect(showRoomPreview({ full: true, windows: 0, slotState: { kind: 'one', title: 'x' }, undo: false })).toBe(false);
    expect(showRoomPreview({ full: true, windows: 0, slotState: none, undo: true })).toBe(false);
  });
});

describe('previewEvents', () => {
  const data = getData();
  const zones = [...data.zones].sort((a, b) => a.midnightMs - b.midnightMs);

  it('за тиждень до свята — обличчя чотирьох перших поясів за північчю, без Росії й Білорусі', () => {
    const now = zones[0]!.midnightMs - 7 * 86_400_000;
    const evs = previewEvents(data, now, 4);
    expect(evs.map((e) => e.zoneId)).toEqual(zones.slice(0, 4).map((z) => z.id));
    expect(evs.map((e) => e.cityId)).toContain('auckland');
    expect(evs.some((e) => e.countryIso === 'RU' || e.countryIso === 'BY')).toBe(false);
  });

  it('пояси, де північ минула, пропускає; телефон — два вікна', () => {
    const now = zones[1]!.midnightMs;
    const evs = previewEvents(data, now, 2);
    expect(evs.map((e) => e.zoneId)).toEqual(zones.slice(2, 4).map((z) => z.id));
  });
});

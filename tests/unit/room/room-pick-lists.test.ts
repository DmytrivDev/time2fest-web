/** Списки вибору кімнати (власник 2026-12-27): найближча північ, що вже у вікнах, «У твоєму графіку». */
import { describe, expect, it } from 'vitest';
import { getData } from '@/lib/data/load';
import { streamRows } from '@/lib/live/countryData';
import { sceneIdOf } from '@/lib/live/sceneId';
import { scheduleGroups } from '@/lib/live/scheduleRows';
import { nearestZone } from '@/lib/room/nearestMidnight';
import { takenIds } from '@/lib/room/takenIds';

const data = getData();
const MIN = 60_000;
const at = (id: string) => data.eventsById.get(id)!.midnightMs;

describe('найближча північ', () => {
  it('після півночі Бангкока — ще вона, далі наступна', () => {
    const m = at('evt_bangkok_2027');
    expect(nearestZone(data, m + 5 * MIN)?.midnightMs).toBe(m);
    expect(nearestZone(data, m + 16 * MIN)!.midnightMs).toBeGreaterThan(m);
  });
  it('усі минули — остання', () => {
    expect(nearestZone(data, data.zones.at(-1)!.midnightMs + 9e8)).toBe(data.zones.at(-1));
  });
});

describe('уже у вікнах', () => {
  const windows = [
    { slot: 0, sourceId: 'src_london_1', eventId: 'evt_london_2027' },
    { slot: 1, sourceId: 'src_paris_1', eventId: 'evt_paris_2027', auto: true as const },
  ];
  it('трансляції всіх вікон неактивні — і того, що замінюють', () => {
    const ids = takenIds(data, windows, 1, 0, () => false);
    expect(ids.has('src_london_1')).toBe(true);
    expect(ids.has('src_paris_1')).toBe(true);
  });
  it('місце показує сцену: його трансляцію бере лише воно саме', () => {
    const own = takenIds(data, windows, 1, 1, () => true);
    expect(own.has(sceneIdOf('evt_paris_2027'))).toBe(true);
    expect(own.has('src_paris_1')).toBe(false);
    expect(takenIds(data, windows, 1, 0, () => true).has('src_paris_1')).toBe(true);
  });
});

describe('«У твоєму графіку»', () => {
  const m = at('evt_paris_2027');
  const rows = streamRows(data, data.events.filter((e) => e.midnightMs === m), m);
  it('країни в порядку додавання; трансляції, потім сцена; без трансляцій — лише сцена; інша північ не входить', () => {
    const groups = scheduleGroups(data, ['evt_niamey_2027', 'evt_paris_2027', 'evt_london_2027'], m, rows, m);
    expect(groups.map((g) => g.iso)).toEqual(['NE', 'FR']);
    expect(groups[0]!.streams).toEqual([]);
    expect(groups[0]!.scenes.map((r) => r.id)).toEqual([sceneIdOf('evt_niamey_2027')]);
    expect(groups[1]!.streams.length).toBeGreaterThan(0);
    expect(groups[1]!.scenes.length).toBeGreaterThan(0);
  });
  it('порожній графік — групи немає', () => {
    expect(scheduleGroups(data, [], m, rows, m)).toEqual([]);
  });
});

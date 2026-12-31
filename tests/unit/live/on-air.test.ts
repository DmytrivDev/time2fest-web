/** «Зараз в ефірі» (рішення власника 2026-12-29): усе, що йде, за видом; сцени - лише місць, де північ попереду. */
import { describe, expect, it } from 'vitest';
import type { Dataset, StreamSource } from '@/lib/data/types';
import { getData } from '@/lib/data/load';
import { nowNextItems } from '@/lib/live/homeData';
import { onAirRows, onAirScenes } from '@/lib/live/onAir';

const data = getData();
const now = data.zones[3]!.midnightMs + 1;
const ahead = data.events.filter((e) => e.midnightMs > now);
const src = (id: string, kind: StreamSource['kind'], order: number, videoId = id): StreamSource =>
  ({ id, kind, order, platform: 'youtube', videoId, url: `https://www.youtube.com/watch?v=${videoId}`, status: 'live', isLive: true, embeddable: true, title: { uk: id } }) as unknown as StreamSource;
const withChains = (chains: [string, StreamSource[]][]): Dataset => ({
  ...data,
  chainsByEventId: new Map(chains.map(([eventId, sources]) => [eventId, { eventId, sources }])) as Dataset['chainsByEventId'],
});
const [a, b] = [ahead[0]!, ahead.find((e) => e.midnightMs > ahead[0]!.midnightMs)!];

describe('onAirRows', () => {
  const live = withChains([
    [a.id, [src('cam-a', 'webcam', 1000), src('tv-a', 'tv', 500)]],
    [b.id, [src('main-b', 'main', 1), src('tv-b', 'tv', 501, 'tv-a'), { ...src('off-b', 'main', 2), isLive: false }]],
  ]);
  it('спершу найближча північ (телеканал, вебкамера), далі наступна; те саме відео - раз, вимкнене - ні', () => {
    expect(onAirRows(live, now).map((r) => r.id)).toEqual(['tv-a', 'cam-a', 'main-b']);
  });
  it('у межах однієї півночі: головна трансляція ефіру, святкування, телеканали, вебкамери', () => {
    const slot = data.events.filter((e) => e.midnightMs === a.midnightMs).sort((x, y) => y.popularity - x.popularity);
    const [x, y] = [slot[0]!, slot[1]!];
    const set = withChains([[x.id, [src('main-x', 'main', 1), src('cam-x', 'webcam', 1000)]], [y.id, [src('main-y', 'main', 1), src('tv-y', 'tv', 500)]]]);
    expect(onAirRows(set, now).map((r) => r.id)).toEqual(['main-x', 'main-y', 'tv-y', 'cam-x']);
    expect(onAirRows(set, now, y.id).map((r) => r.id)).toEqual(['main-y', 'main-x', 'tv-y', 'cam-x']);
  });
  it('спершу по одній від кожної країни, потім другі й треті (власник 2026-12-31)', () => {
    const slot = data.events.filter((e) => e.midnightMs === a.midnightMs).sort((x, y) => y.popularity - x.popularity);
    const x = slot[0]!;
    const y = slot.find((e) => e.countryIso !== x.countryIso)!;
    const set = withChains([[x.id, [src('x1', 'main', 1), src('x2', 'main', 2), src('x3', 'tv', 3)]], [y.id, [src('y1', 'main', 1), src('y2', 'main', 2)]]]);
    expect(onAirRows(set, now).map((r) => r.id)).toEqual(['x1', 'y1', 'x2', 'x3', 'y2']);
  });
  it('хто вже зустрів, виходить зі списку через 5 хвилин після півночі', () => {
    const at = (t: number) => onAirRows(live, t).map((r) => r.id);
    expect(at(a.midnightMs + 4 * 60_000)[0]).toBe('tv-a');
    expect(at(a.midnightMs + 5 * 60_000)).toEqual(['main-b', 'tv-b']);
  });
});

it('сцени - усі місця, де Новий рік попереду, найближчі першими', () => {
  const scenes = onAirScenes(data, now);
  expect(scenes).toHaveLength(ahead.length);
  expect(scenes.every((r, i) => i === 0 || scenes[i - 1]!.midnightMs <= r.midnightMs)).toBe(true);
});

it('«Зараз і далі на головній»: одна картка на північ, решта графіка людини - лише для «Мій графік»', () => {
  const plain = nowNextItems(data, now, [], { scheduled: true, mainCards: true });
  expect(new Set(plain.map((i) => i.midnightMs)).size).toBe(plain.length);
  const other = data.events.find((e) => !plain.some((i) => i.id === e.id))!;
  const mine = nowNextItems(data, now, [other.id], { scheduled: true, mainCards: true });
  expect(mine.filter((i) => i.mineOnly).map((i) => i.id)).toEqual([other.id]);
  expect(mine).toHaveLength(plain.length + 1);
});

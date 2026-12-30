/** «Зараз в ефірі» (рішення власника 2026-12-29): усе, що йде, за видом; сцени - лише місць, де північ попереду. */
import { describe, expect, it } from 'vitest';
import type { Dataset, StreamSource } from '@/lib/data/types';
import { getData } from '@/lib/data/load';
import { nowNextItems } from '@/lib/live/homeData';
import { onAirRows, onAirScenes, WALL_PICKS, wallOrder } from '@/lib/live/onAir';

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
  it('спершу святкування, далі телеканали, далі вебкамери; те саме відео - раз, вимкнене - ні', () => {
    expect(onAirRows(live, now).map((r) => r.id)).toEqual(['main-b', 'tv-a', 'cam-a']);
  });
  it('головна трансляція ефіру стоїть першою', () => {
    const two = withChains([[a.id, [src('main-a', 'main', 1)]], [b.id, [src('main-b', 'main', 1)]]]);
    expect(onAirRows(two, now)[0]!.id).toBe('main-a');
    expect(onAirRows(two, now, b.id)[0]!.id).toBe('main-b');
  });
});

describe('wallOrder', () => {
  const start = data.zones[0]!.midnightMs - 3_600_000;
  const of = (city: string) => data.events.find((e) => e.cityId === city)!;
  const early = [...data.events].sort((x, y) => x.midnightMs - y.midnightMs).slice(0, 8);
  const tv = (id: string): [string, StreamSource[]] => [id, [src(`tv-${id}`, 'tv', 500)]];
  const cities = (set: Dataset, at: number) => wallOrder(set, onAirRows(set, at), at).map((r) => set.eventsById.get(r.eventId)!.cityId);
  it('перший екран: найближча північ, далі Нью-Йорк, Лондон і Париж упереміш з найближчими; нічого не губить', () => {
    const set = withChains([...early.map((e) => tv(e.id)), ...['new-york', 'london', 'paris', 'berlin', 'madrid'].map((c) => tv(of(c).id))]);
    const got = cities(set, start);
    expect(got[0]).toBe(early[0]!.cityId);
    expect([got[1], got[3], got[5], got[7], got[9]]).toEqual(['new-york', 'london', 'paris', 'berlin', 'madrid']);
    expect(new Set(got).size).toBe(13);
  });
  it('святкування лишаються першими; місто, де Новий рік уже настав, більше не висувається', () => {
    const set = withChains([[early[7]!.id, [src('main-x', 'main', 1)]], ...early.slice(0, 3).map((e) => tv(e.id)), tv(of('paris').id), tv(of('new-york').id)]);
    expect(cities(set, start)[0]).toBe(early[7]!.cityId);
    expect(cities(set, start)[1]).toBe('new-york');
    const got = cities(set, of('paris').midnightMs + 60_000);
    expect(got.indexOf('new-york')).toBeLessThan(got.indexOf('paris'));
  });
  it('вебкамери, які вибрав власник, стоять перед телеканалами у його порядку, святкування - ще вище', () => {
    const cam = (city: string, id: string): [string, StreamSource[]] => [of(city).id, [src(`tv-${city}`, 'tv', 500), src(id, 'webcam', 1000)]];
    const set = withChains([cam('auckland', 'src_auckland_2'), cam('sydney', 'src_sydney_1'), cam('paris', 'src_paris_1'), [of('tokyo').id, [src('main-x', 'main', 1), src('tv-x', 'tv', 500)]]]);
    const ids = (at: number) => wallOrder(set, onAirRows(set, at), at).map((r) => r.id);
    expect(ids(start).slice(0, 4)).toEqual(['main-x', 'src_sydney_1', 'src_auckland_2', 'src_paris_1']);
    expect(ids(start)).toHaveLength(8);
    // Салют після півночі камера ще показує; коли місце вийшло з ефіру, його вікно бере наступна.
    const auckland = of('auckland').midnightMs;
    expect(ids(auckland + 60_000).slice(1, 4)).toEqual(['src_sydney_1', 'src_auckland_2', 'src_paris_1']);
    expect(ids(auckland + 31 * 60_000).slice(1, 3)).toEqual(['src_sydney_1', 'src_paris_1']);
  });
  it('у списку вибраних немає повторів і вистачає на 12 вікон', () => {
    expect(new Set(WALL_PICKS).size).toBe(WALL_PICKS.length);
    expect(WALL_PICKS.length).toBeGreaterThanOrEqual(12);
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

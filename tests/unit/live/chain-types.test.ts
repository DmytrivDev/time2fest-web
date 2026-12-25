import { describe, expect, it } from 'vitest';
import { getData } from '@/lib/data/load';
import type { StreamChain, StreamSource } from '@/lib/data/types';
import { chainTypesKey, liveTypeOf } from '@/lib/live/chainTypes';
import { eventCard } from '@/lib/live/homeData';
import { buildMapModel } from '@/lib/map/model';

const src = (id: string, over: Partial<StreamSource>): StreamSource => ({
  id,
  platform: 'youtube',
  videoId: 'aaaaaaaaaaa',
  url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa',
  kind: 'webcam',
  title: { uk: id },
  order: 1000,
  status: 'live',
  embeddable: true,
  lastChecked: '2026-12-25T12:00:00Z',
  verified: true,
  isLive: true,
  ...over,
});
const chains = new Map<string, StreamChain>([
  ['evt_bangkok_2027', { eventId: 'evt_bangkok_2027', sources: [src('cam-bkk', {})] }],
  ['evt_berlin_2027', { eventId: 'evt_berlin_2027', sources: [src('cam-ber', {})] }],
]);
const now = Date.parse('2026-12-25T15:00:00Z');

describe('stream types come from the sources (SPEC-21b)', () => {
  it('a live camera is called a camera on the card, whatever the catalogue says about the event', () => {
    const data = { ...getData(), chainsByEventId: chains };
    for (const id of chains.keys()) expect(eventCard(data, data.eventsById.get(id)!, now, []).celebrationType).toBe('webcam');
    const tv = { eventId: 'x', sources: [src('tv', { kind: 'tv', order: 0, status: 'expected', isLive: false, startsAt: '2026-12-31T23:00:00Z' }), src('cam', {})] };
    expect(liveTypeOf(tv, now, 'main')).toBe('webcam');
    expect(liveTypeOf(undefined, now, 'main')).toBe('main');
  });

  it('the map shows the cities that have a source, and no others', () => {
    const map = buildMapModel(getData(), chains);
    const streams = map.zones.flatMap((z) => z.streams ?? []);
    expect(streams.map((s) => s.cityId).sort()).toEqual(['bangkok', 'berlin']);
    expect(map.zones.reduce((n, z) => n + (z.streamCount ?? 0), 0)).toBe(2);
    expect(map.cities.find((c) => c.id === 'new-york')?.stream).toBe('none');
  });

  it('the key changes with the list of sources, not with their status', () => {
    const paused = new Map([...chains].map(([k, c]) => [k, { ...c, sources: c.sources.map((s) => ({ ...s, status: 'expected' as const })) }]));
    expect(chainTypesKey(paused)).toBe(chainTypesKey(chains));
    expect(chainTypesKey(new Map([...chains].slice(1)))).not.toBe(chainTypesKey(chains));
  });
});

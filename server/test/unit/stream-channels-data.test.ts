/** `data/stream-channels.json` (SPEC-21a AC-39) and the import registry order (AC-42). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StreamChannelsFileSchema } from '@time2fest/contracts/schemas';
import { describe, expect, it } from 'vitest';
import { activeSourceCount } from '../../src/domain/live/candidates';
import { LIVE_DEFAULTS, RESERVE_ORDER, TV_ORDER } from '../../src/domain/live/config';
import { createCities, isCatalogCity } from '../../src/domain/live/cities';
import { chainsFromData, fitPlaces, mergeChains } from '../../src/live/import';
import { channelsFromData, mergeChannels } from '../../src/live/importChannels';
import { importRegistry } from '../../src/registries/imports';
import { scheduleEvents } from '../helpers/scheduleEvents';

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../data/stream-channels.json');
const text = fs.readFileSync(file, 'utf8');
const raw = JSON.parse(text) as unknown;

const data = (f: string) => JSON.parse(fs.readFileSync(path.join(path.dirname(file), f), 'utf8')) as unknown;

describe('the world lists (SPEC-21b)', () => {
  const events = scheduleEvents();
  const zoneOf = new Map(events.map((e) => [e.eventId, e.zoneId]));

  it('every channel is push-only, of a place we have, and is not on the first list', () => {
    const world = channelsFromData(data('stream-channels-world.json'), (id) => zoneOf.get(id)).channels;
    expect(world.length).toBeGreaterThan(4_900);
    const first = channelsFromData(raw);
    expect(mergeChannels(first, { channels: world, blacklist: [] }).channels).toHaveLength(first.channels.length + world.length);
    for (const c of world) {
      expect(c.priority).toBe(4);
      expect(c.eventIds.length, c.name).toBeGreaterThan(0);
      for (const e of c.eventIds) expect(c.zones, `${c.name} ${e}`).toContain(zoneOf.get(e));
    }
  });

  it('children, games, shops and film archives are never followed', () => {
    const file = channelsFromData(data('stream-channels-world.json'), (id) => zoneOf.get(id));
    expect(file.blacklist.length).toBeGreaterThan(170);
    const blocked = new Set(file.blacklist.map((b) => b.channelId));
    expect(file.channels.filter((c) => blocked.has(c.channelId))).toEqual([]);
    expect(blocked.has('UC0pHdbHRCREJJQhGSUDH61g')).toBe(true); // Pocoyo, once shown as the New Year of Paris
  });

  it('the first list wins for a channel of both, and the main event stays first', () => {
    const a = { channelId: 'a', name: 'A', kind: 'tv', zones: [], eventIds: ['z', 'b'], titleMatch: null, seasons: [], priority: 1 };
    const merged = mergeChannels({ channels: [a], blacklist: [{ channelId: 'c', reason: 'r' }] }, { channels: [{ ...a, priority: 4 }, { ...a, channelId: 'c' }], blacklist: [] });
    expect(merged.channels).toEqual([a]);
  });

  it('the reserve TV and cameras stand behind every celebration and fit the ceilings', () => {
    const world = chainsFromData(data('streams-world.json'));
    expect(world.length).toBeGreaterThan(150);
    for (const s of world) {
      expect(zoneOf.has(s.eventId), s.eventId).toBe(true);
      expect(s.order, s.sourceId).toBeGreaterThanOrEqual(s.kind === 'webcam' ? RESERVE_ORDER : TV_ORDER);
    }
    const all = mergeChains(chainsFromData(data('streams.json')), world);
    for (const id of zoneOf.keys()) expect(activeSourceCount(all.filter((s) => s.eventId === id)), id).toBeLessThanOrEqual(LIVE_DEFAULTS.maxSourcesPerEvent);
  });

  it('a camera of another city says so: a city its title names is its `city`, with the names of the city list', () => {
    const cities = createCities(data('cities-world.json'));
    const country = new Map(events.map((e) => [e.eventId, e.country as string]));
    // A district, a street or another name of the event's own city.
    const NOT_THE_PLACE = new Set(['cl:providencia', 'it:venice', 'mx:mexico', 'us:brooklyn', 'us:manhattan']);
    const world = chainsFromData(data('streams-world.json'));
    for (const s of world) {
      const [head, ...rest] = s.name.split(' · ');
      const iso = country.get(s.eventId) as string;
      if (s.city) {
        expect(head, s.name).toBe(s.city.name.uk);
        expect(s.city.key.slice(0, 3), s.name).toBe(`${iso.toLowerCase()}:`);
        const known = cities.byKey(s.city.key);
        if (known) expect(s.city.name).toEqual(known.name);
      }
      if (s.kind !== 'webcam') continue;
      const named = cities.named(rest.join(' '), iso);
      if (!named || NOT_THE_PLACE.has(named.key)) continue;
      if (s.city) expect(s.city.key, s.name).toBe(named.key);
      else expect(isCatalogCity(named, events.filter((e) => e.eventId === s.eventId)), `${s.name}: films ${named.key}`).toBe(true);
    }
    expect(world.filter((s) => s.city).length).toBeGreaterThan(30);
  });

  it('the TV of a country with several midnights stands at the midnight of its own city', () => {
    const at = (name: string) => chainsFromData(data('streams-world.json')).find((s) => s.name.endsWith(name))?.eventId;
    expect([at('Kompas TV'), at('Milenio Television'), at('CBC News Toronto')]).toEqual(['evt_jakarta_2027', 'evt_mexico-city_2027', 'evt_toronto_2027']);
  });

  it('an empty database takes three cities a country, and in each one TV and two cameras', () => {
    const rows = fitPlaces(mergeChains(chainsFromData(data('streams.json')), chainsFromData(data('streams-world.json'))), events);
    const of = (id: string) => rows.filter((r) => r.eventId === `evt_${id}_2027`).map((r) => r.city?.key ?? 'own');
    // Four catalog cities of the USA at that midnight: no room for Houston.
    expect(of('dallas')).toEqual([]);
    expect(of('johannesburg')).toEqual(['za:cape-town']);
    expect(new Set(of('warsaw'))).toEqual(new Set(['own', 'pl:krotoszyn', 'pl:wolsztyn']));
    const own = (e: (typeof events)[number]) => events.filter((x) => x.country === e.country && x.moment === e.moment).map((x) => x.eventId);
    for (const e of events) {
      const ids = own(e);
      const other = new Set(rows.filter((r) => ids.includes(r.eventId) && r.city).map((r) => r.city?.key));
      if (other.size) expect(ids.length + other.size, e.eventId).toBeLessThanOrEqual(LIVE_DEFAULTS.citiesPerCountry);
    }
    const classes = new Map<string, number>();
    for (const r of rows.filter((x) => x.order >= TV_ORDER)) {
      const key = `${r.eventId} ${r.city?.key ?? ''} ${r.order >= RESERVE_ORDER ? 'cam' : 'tv'}`;
      classes.set(key, (classes.get(key) ?? 0) + 1);
    }
    for (const [key, n] of classes) expect(n, key).toBeLessThanOrEqual(key.endsWith('cam') ? LIVE_DEFAULTS.webcamsPerCity : LIVE_DEFAULTS.tvPerCity);
  });
});

describe('data/stream-channels.json', () => {
  it('passes the schema and holds 99 distinct channels and a blacklist section', () => {
    const parsed = StreamChannelsFileSchema.parse(raw);
    expect(parsed.channels).toHaveLength(99);
    expect(new Set(parsed.channels.map((c) => c.channelId)).size).toBe(99);
    expect(Array.isArray(parsed.blacklist)).toBe(true);
    expect(channelsFromData(raw).channels).toHaveLength(99);
  });

  it('holds no evidence links, summaries or watch urls', () => {
    for (const token of ['watch?v=', 'evidence', 'summary']) expect(text).not.toContain(token);
  });

  it('the import registry is catalog, chains, channels, products', () => {
    expect(importRegistry.map((r) => r.key)).toEqual(['catalog', 'chains', 'channels', 'products']);
  });
});

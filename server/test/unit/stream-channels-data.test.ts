/** `data/stream-channels.json` (SPEC-21a AC-39) and the import registry order (AC-42). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StreamChannelsFileSchema } from '@time2fest/contracts/schemas';
import { describe, expect, it } from 'vitest';
import { activeSourceCount } from '../../src/domain/live/candidates';
import { LIVE_DEFAULTS, RESERVE_ORDER, TV_ORDER } from '../../src/domain/live/config';
import { chainsFromData, mergeChains } from '../../src/live/import';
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
    expect(world.length).toBeGreaterThan(5_000);
    const first = channelsFromData(raw);
    expect(mergeChannels(first, { channels: world, blacklist: [] }).channels).toHaveLength(first.channels.length + world.length);
    for (const c of world) {
      expect(c.priority).toBe(4);
      expect(c.eventIds.length, c.name).toBeGreaterThan(0);
      for (const e of c.eventIds) expect(c.zones, `${c.name} ${e}`).toContain(zoneOf.get(e));
    }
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

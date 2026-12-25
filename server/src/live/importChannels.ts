/**
 * `import channels` (SPEC-21a AC-40 ... AC-42), ring 3: `data/stream-channels.json` and the world list
 * `data/stream-channels-world.json` (SPEC-21b) to the `stream-channels` rows; a channel of both is taken from the first. No
 * Payload import: it works through ports, like `live/import.ts`.
 *
 * Order: validate the file, read the stored rows, plan, print the report. Only with `apply` anything is written, in one
 * transaction with ONE journal row. No version bump, no event, no YouTube call: a new channel lands in state `watched`
 * with an empty uploads playlist (filled by the watch job). A channel with `adminEditedAt` is never written; an entry
 * of the blacklist is only added, never removed, and `blacklisted` is never unset.
 */
import { StreamChannelsFileSchema } from '@time2fest/contracts/schemas';
import { z } from 'zod';
import type { Journal } from '../audit/ports';
import type { Clock } from '../ports';
import type { LiveEventSource, LiveStore, Tx } from './ports';

export const CHANNELS_IMPORT_ACTION = 'streams.channels-import';
export const CHANNELS_FILE = 'stream-channels.json';
/** The push-only channels of the whole world; may be absent. */
export const WORLD_CHANNELS_FILE = 'stream-channels-world.json';
/** A report names this many keys of a group at most. */
const LISTED = 40;
const IMPORT_SOURCE = 'import';

export interface ImportedChannel {
  channelId: string;
  name: string;
  kind: string;
  zones: string[];
  /** The events of the channel's own place, its main one first, and the camera's title (SPEC-21b). */
  eventIds: string[];
  titleMatch: string | null;
  seasons: string[];
  priority: number;
}

export interface StoredChannel extends ImportedChannel {
  blacklisted: boolean;
  blacklistSource: string | null;
  /** Edited in the admin (`adminEditedAt` set). */
  protected: boolean;
}

export interface ChannelImportStore {
  readChannels(): Promise<StoredChannel[]>;
  addChannels(tx: Tx, channels: readonly ImportedChannel[]): Promise<void>;
  changeChannels(tx: Tx, channels: readonly ImportedChannel[]): Promise<void>;
  /** A blacklist entry of a channel that has no row yet. */
  addBlacklisted(tx: Tx, channelId: string, reason: string, source: string): Promise<void>;
  /** A blacklist entry of a stored, not yet blacklisted channel. */
  blacklistExisting(tx: Tx, channelId: string, reason: string, source: string): Promise<void>;
}

export type ChannelGroup = 'add' | 'change' | 'same' | 'skipped-admin-edited';
export type BlacklistGroup = 'add' | 'same' | 'kept-admin';
const GROUPS: readonly ChannelGroup[] = ['add', 'change', 'same', 'skipped-admin-edited'];
const BL_GROUPS: readonly BlacklistGroup[] = ['add', 'same', 'kept-admin'];

export interface ChannelsPlan {
  channels: { group: ChannelGroup; channel: ImportedChannel }[];
  blacklist: { group: BlacklistGroup; channelId: string; reason: string; stored: boolean }[];
  counts: Record<ChannelGroup, number>;
  blacklistCounts: Record<BlacklistGroup, number>;
}

export interface ChannelsImportResult {
  code: 0 | 1;
  lines: string[];
  plan?: ChannelsPlan;
}

export interface ChannelsImportPorts {
  live: LiveStore;
  /** The zones of a channel that names only its events. */
  events: LiveEventSource;
  channels: ChannelImportStore;
  journal: Journal;
  clock: Clock;
}

export interface ChannelsFileRows {
  channels: ImportedChannel[];
  blacklist: { channelId: string; reason: string }[];
}

const byId = <T extends { channelId: string }>(a: T, b: T) => (a.channelId < b.channelId ? -1 : a.channelId > b.channelId ? 1 : 0);

/** The rows of the file; throws on an invalid file. A channel without zones gets those of its events (`zoneOf`). */
export function channelsFromData(raw: unknown, zoneOf: (eventId: string) => string | undefined = () => undefined): ChannelsFileRows {
  const file = StreamChannelsFileSchema.parse(raw);
  const channels = new Map<string, ImportedChannel>();
  for (const c of file.channels) {
    const zones = c.zones ?? (c.eventIds ?? []).map(zoneOf).filter((z): z is string => z !== undefined);
    channels.set(c.channelId, { channelId: c.channelId, name: c.name, kind: c.kind, zones: [...new Set(zones)].sort(), eventIds: [...new Set(c.eventIds ?? [])], titleMatch: c.titleMatch ?? null, seasons: [file.season], priority: c.priority });
  }
  const blacklist = new Map(file.blacklist.map((b) => [b.channelId, b.reason]));
  return {
    channels: [...channels.values()].sort(byId),
    blacklist: [...blacklist].map(([channelId, reason]) => ({ channelId, reason })).sort(byId),
  };
}

/** Both lists as one: the first wins for a channel of both, and nothing on a blacklist is followed. */
export function mergeChannels(first: ChannelsFileRows, second: ChannelsFileRows): ChannelsFileRows {
  const blacklist = new Map([...second.blacklist, ...first.blacklist].map((b) => [b.channelId, b]));
  const taken = new Set(first.channels.map((c) => c.channelId));
  return { channels: [...first.channels, ...second.channels.filter((c) => !taken.has(c.channelId) && !blacklist.has(c.channelId))].sort(byId), blacklist: [...blacklist.values()].sort(byId) };
}

const sameFields = (have: StoredChannel, want: ImportedChannel): boolean =>
  have.name === want.name &&
  have.kind === want.kind &&
  have.priority === want.priority &&
  JSON.stringify([...have.zones].sort()) === JSON.stringify(want.zones) &&
  JSON.stringify(have.eventIds) === JSON.stringify(want.eventIds) &&
  have.titleMatch === want.titleMatch &&
  want.seasons.every((s) => have.seasons.includes(s));

/** Pure plan: what an import would do with the stored rows. A changed channel keeps the seasons it already has. */
export function planChannels(file: ChannelsFileRows, stored: readonly StoredChannel[]): ChannelsPlan {
  const have = new Map(stored.map((s) => [s.channelId, s]));
  const counts: Record<ChannelGroup, number> = { add: 0, change: 0, same: 0, 'skipped-admin-edited': 0 };
  const blacklistCounts: Record<BlacklistGroup, number> = { add: 0, same: 0, 'kept-admin': 0 };
  const channels = file.channels.map((channel) => {
    const row = have.get(channel.channelId);
    const group: ChannelGroup = !row ? 'add' : row.protected ? 'skipped-admin-edited' : sameFields(row, channel) ? 'same' : 'change';
    counts[group] += 1;
    const out = group === 'change' && row ? { ...channel, seasons: [...new Set([...row.seasons, ...channel.seasons])].sort() } : channel;
    return { group, channel: out };
  });
  const blacklist = file.blacklist.map((b) => {
    const row = have.get(b.channelId);
    const group: BlacklistGroup = row?.blacklisted ? (row.blacklistSource === IMPORT_SOURCE ? 'same' : 'kept-admin') : 'add';
    blacklistCounts[group] += 1;
    return { group, channelId: b.channelId, reason: b.reason, stored: row !== undefined };
  });
  return { channels, blacklist, counts, blacklistCounts };
}

/** The keys of one group, cut to a readable length. */
export function listed(keys: readonly string[]): string[] {
  const lines = keys.slice(0, LISTED).map((key) => `  ${key}`);
  return keys.length > LISTED ? [...lines, `  … ${keys.length - LISTED} more`] : lines;
}

export function channelsReportLines(plan: ChannelsPlan): string[] {
  const titles: Record<ChannelGroup, string> = { add: 'add', change: 'change', same: 'same', 'skipped-admin-edited': 'skipped (changed in the admin)' };
  const lines: string[] = [];
  for (const group of GROUPS) {
    const keys = plan.channels.filter((e) => e.group === group).map((e) => `stream-channels/${e.channel.channelId}`);
    lines.push(`${titles[group]}: ${keys.length}`);
    lines.push(...listed(keys));
  }
  for (const group of BL_GROUPS) {
    const keys = plan.blacklist.filter((e) => e.group === group).map((e) => `blacklist/${e.channelId}`);
    lines.push(`blacklist ${group}: ${keys.length}`);
    lines.push(...listed(keys));
  }
  return lines;
}

export async function importChannels(ports: ChannelsImportPorts, run: { apply: boolean; readSource(file: string): unknown }): Promise<ChannelsImportResult> {
  const zones = new Map((await ports.events.events()).map((e) => [e.eventId, e.zoneId]));
  const notes: string[] = [];
  let file: ChannelsFileRows | undefined;
  for (const name of [CHANNELS_FILE, WORLD_CHANNELS_FILE]) {
    let raw: unknown;
    try {
      raw = run.readSource(name);
    } catch {
      if (name === CHANNELS_FILE) return { code: 1, lines: [`${name}: cannot be read`] };
      notes.push(`${name}: not read`);
      continue;
    }
    try {
      const unknown = new Set<string>();
      const rows = channelsFromData(raw, (eventId) => {
        if (!zones.has(eventId)) unknown.add(eventId);
        return zones.get(eventId);
      });
      if (unknown.size) notes.push(`${name}: events not in the catalog: ${unknown.size}`, ...listed([...unknown].sort()));
      file = file ? mergeChannels(file, rows) : rows;
    } catch (err) {
      const issues = err instanceof z.ZodError ? err.issues.slice(0, 20).map((i) => `${name}: ${i.path.map(String).join('.') || '(root)'}: ${i.message}`) : [];
      return { code: 1, lines: issues.length ? issues : [`${name}: invalid`] };
    }
  }
  if (!file) return { code: 1, lines: [`${CHANNELS_FILE}: cannot be read`] };
  const plan = planChannels(file, await ports.channels.readChannels());
  const lines = [...notes, ...channelsReportLines(plan)];
  if (!run.apply) return { code: 0, lines: ['dry run: nothing is written', ...lines], plan };

  const changed = plan.counts.add + plan.counts.change + plan.blacklistCounts.add;
  if (changed === 0) return { code: 0, lines: ['applied', ...lines], plan };
  try {
    await ports.live.inTransaction(null, async (tx) => {
      const of = (group: ChannelGroup) => plan.channels.filter((e) => e.group === group).map((e) => e.channel);
      await ports.channels.addChannels(tx, of('add'));
      await ports.channels.changeChannels(tx, of('change'));
      for (const b of plan.blacklist) {
        if (b.group !== 'add') continue;
        if (b.stored) await ports.channels.blacklistExisting(tx, b.channelId, b.reason, IMPORT_SOURCE);
        else await ports.channels.addBlacklisted(tx, b.channelId, b.reason, IMPORT_SOURCE);
      }
      await ports.journal.append(tx, {
        actor: { kind: 'system', id: 'import', label: 'import' },
        action: CHANNELS_IMPORT_ACTION,
        target: { collection: 'stream-channels', id: 'import' },
        at: ports.clock.now(),
        before: null,
        after: { ...plan.counts, blacklistAdd: plan.blacklistCounts.add, blacklistSame: plan.blacklistCounts.same, blacklistKeptAdmin: plan.blacklistCounts['kept-admin'] },
        revertOf: null,
      });
    });
    return { code: 0, lines: ['applied', ...lines], plan };
  } catch (err) {
    return { code: 1, lines: [`import failed and was rolled back: ${err instanceof Error ? err.name : 'error'}`] };
  }
}

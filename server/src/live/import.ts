/**
 * `import chains` (SPEC-12 AC-9, AC-68, AC-69), ring 3: `data/streams.json` and the reserve TV and cameras of the world
 * `data/streams-world.json` (SPEC-21b) to the `stream-sources` rows; the first file wins for a video of both. No Payload
 * import: it works through ports, like `catalog/import.ts`.
 *
 * Order: validate the file, read the stored rows, plan (add / change / same / skipped-admin-edited), print the report.
 * Only with `apply` anything is written, in one transaction: the added and changed rows, one live-version bump, one
 * summary journal row and one `live.changed` (the last three only if something changed). A source with `adminEditedAt`
 * or an `override` is never written; a changed source gets only its static fields (the poller owns status and times).
 */
import { StreamChainSchema } from '@time2fest/contracts/schemas';
import { z } from 'zod';
import type { Journal } from '../audit/ports';
import type { EventPublisher } from '../events/ports';
import { activeSourceCount } from '../domain/live/candidates';
import { groupOf, placeFor, type PlacedSource } from '../domain/live/placeLimits';
import { WEBCAM_KIND } from '../domain/live/autopilot';
import { LIVE_DEFAULTS, RESERVE_ORDER, type LiveConfig } from '../domain/live/config';
import type { LiveEvent } from '../domain/live/moment';
import type { Clock } from '../ports';
import { LIVE_CHANGED_TOPIC, type LiveChangedPayload } from './poller';
import { listed } from './importChannels';
import type { ImportedSource, LiveEventSource, LiveImportStore, LiveStore, StoredImportSource } from './ports';

export const CHAINS_IMPORT_ACTION = 'live.import';
export const STREAMS_FILE = 'streams.json';
/** Ordinary 24/7 TV and cameras of the world, with the orders of their tiers; may be absent. */
export const WORLD_STREAMS_FILE = 'streams-world.json';
/** `hiddenReason` of a stored source whose real city has no place in its country. */
export const NO_PLACE_REASON = 'no-place: its city is beyond the limit of the country';

const StreamsFileSchema = z.object({ chains: z.array(StreamChainSchema) });

export type ChainsGroup = 'add' | 'change' | 'same' | 'skipped-admin-edited';
const GROUPS: readonly ChainsGroup[] = ['add', 'change', 'same', 'skipped-admin-edited'];

export interface ChainsPlanEntry {
  group: ChainsGroup;
  source: ImportedSource;
}

export interface ChainsPlan {
  entries: ChainsPlanEntry[];
  counts: Record<ChainsGroup, number>;
}

export interface ChainsImportResult {
  code: 0 | 1;
  lines: string[];
  plan?: ChainsPlan;
  version?: number;
}

export interface ChainsImportPorts {
  live: LiveStore;
  /** The catalog: which events are one country at one midnight. Absent = every event stands alone. */
  events?: LiveEventSource;
  sources: LiveImportStore;
  publisher: EventPublisher;
  journal: Journal;
  clock: Clock;
  /** SPEC-21a AC-23: with it, an event the import would take beyond `maxSourcesPerEvent` active sources is refused. */
  cfg?: LiveConfig;
}

const ms = (v: string | undefined): number | null => {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};

/**
 * The rows of the file: the one mapping the import and the seed share (AC-70). Throws on an invalid file. A camera always
 * stands in the last tier (SPEC-21b), whatever order the file gives it.
 */
export function chainsFromData(raw: unknown): ImportedSource[] {
  const file = StreamsFileSchema.parse(raw);
  const out = new Map<string, ImportedSource>();
  for (const chain of file.chains) {
    for (const s of chain.sources) {
      out.set(s.id, {
        sourceId: s.id,
        eventId: chain.eventId,
        platform: s.platform === 'youtube' ? 'youtube' : 'none',
        videoId: s.videoId ?? null,
        kind: s.kind,
        name: s.title.uk,
        order: s.kind === WEBCAM_KIND && s.order < RESERVE_ORDER ? RESERVE_ORDER + s.order : s.order,
        city: s.city ?? null,
        status: s.status,
        startsAt: ms(s.startsAt),
        embeddable: s.embeddable,
        lastChecked: ms(s.lastChecked),
      });
    }
  }
  return [...out.values()].sort((a, b) => (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0));
}

type ShareConfig = Pick<LiveConfig, 'citiesPerCountry' | 'mainPerCity' | 'tvPerCity' | 'webcamsPerCity'>;

/**
 * Has the country of `r` a free place for it beside `there` (`placeLimits.ts`: three cities, and in each one main stream,
 * one TV and two cameras)? An import only fills what is free: nothing leaves for it.
 */
function hasPlace(r: ImportedSource, there: readonly PlacedSource[], events: readonly LiveEvent[], cfg: ShareConfig): boolean {
  // An event the catalog does not know, or hides, stands alone.
  const known = events.some((e) => e.eventId === r.eventId && !e.hidden);
  const all: readonly LiveEvent[] = known ? events : [{ eventId: r.eventId, zoneId: '', moment: 0, nonMidnight: false, hidden: false }];
  const group = new Set(groupOf(all, r.eventId).map((e) => e.eventId));
  const near = there.filter((s) => group.has(s.eventId));
  // A city the import has hidden still holds its place for `placeFor`: more of its streams must not come in through it.
  const others = new Set(near.flatMap((s) => (s.city && s.city.key !== r.city?.key && !s.dead && !s.hidden ? [s.city.key] : [])));
  if (r.city && group.size + others.size >= cfg.citiesPerCountry) return false;
  const place = placeFor(
    { eventId: r.eventId, city: r.city ? { key: r.city.key, pop: 0 } : null, order: r.order },
    near,
    { events: all, byHand: new Set(), population: () => 0, now: 0, cfg: { ...cfg, mainFreezeMs: 0 } },
  );
  return place.ok && place.out.length === 0;
}

const placed = ({ sourceId, eventId, videoId, order, city }: ImportedSource): PlacedSource => ({ sourceId, eventId, videoId, order, city });

/** The rows that find a place in their city (`hasPlace`), the first of each class: what an empty database takes. */
export function fitPlaces(rows: readonly ImportedSource[], events: readonly LiveEvent[] = [], cfg: ShareConfig = LIVE_DEFAULTS): ImportedSource[] {
  const there: PlacedSource[] = [];
  const fits = new Set<string>();
  for (const r of [...rows].sort((a, b) => a.order - b.order)) {
    if (r.videoId && !hasPlace(r, there, events, cfg)) continue;
    there.push(placed(r));
    fits.add(r.sourceId);
  }
  return rows.filter((r) => fits.has(r.sourceId));
}

const staticKey = (s: Pick<StoredImportSource, 'eventId' | 'platform' | 'videoId' | 'kind' | 'name' | 'order' | 'city'>): string =>
  JSON.stringify([s.eventId, s.platform, s.videoId, s.kind, s.name, s.order, s.city ? [s.city.key, s.city.name.uk, s.city.name.en, s.city.name.es, s.city.name.fr] : null]);

const videoKey = (s: Pick<ImportedSource, 'eventId' | 'videoId'>): string => `${s.eventId} ${s.videoId}`;

/** Pure plan: what an import would do with the stored rows. */
export function planChains(rows: readonly ImportedSource[], stored: readonly StoredImportSource[]): ChainsPlan {
  const byId = new Map(stored.map((s) => [s.sourceId, s]));
  // The same video of the event is already there under another id (an approved one): nothing to add.
  const videos = new Set(stored.filter((s) => s.videoId).map(videoKey));
  const counts: Record<ChainsGroup, number> = { add: 0, change: 0, same: 0, 'skipped-admin-edited': 0 };
  const entries = rows.map((source): ChainsPlanEntry => {
    const have = byId.get(source.sourceId);
    const group: ChainsGroup = !have ? (source.videoId && videos.has(videoKey(source)) ? 'same' : 'add') : have.protected ? 'skipped-admin-edited' : staticKey(have) === staticKey(source) ? 'same' : 'change';
    counts[group] += 1;
    return { group, source };
  });
  return { entries, counts };
}

export function chainsReportLines(plan: ChainsPlan): string[] {
  const titles: Record<ChainsGroup, string> = { add: 'add', change: 'change', same: 'same', 'skipped-admin-edited': 'skipped (changed in the admin)' };
  const lines: string[] = [];
  for (const group of GROUPS) {
    const keys = plan.entries.filter((e) => e.group === group).map((e) => `stream-sources/${e.source.sourceId}`);
    lines.push(`${titles[group]}: ${keys.length}`);
    lines.push(...listed(keys));
  }
  return lines;
}

/** Both files as one: a video of an event in both is the first file's. */
export function mergeChains(first: readonly ImportedSource[], second: readonly ImportedSource[]): ImportedSource[] {
  const ids = new Set(first.map((s) => s.sourceId));
  const videos = new Set(first.map(videoKey));
  return [...first, ...second.filter((s) => !ids.has(s.sourceId) && !videos.has(videoKey(s)))];
}

/**
 * The ceilings against the stored sources with the added and changed rows in place (an added row is active when it has a
 * video; a changed one keeps its stored dead / hidden flags); only events the import writes are checked. `full` = the
 * events beyond `maxSourcesPerEvent` (AC-23): the import is refused. An added row without a free place in its
 * city or country (`hasPlace`) is only left out (`leftOut`): the next import takes it when one before it is gone. A stored
 * row that moves to another city or event asks for its place anew; without one it is hidden (`takenOff`), not shown under
 * a wrong name. The rows of the first file, checked by hand, take their places first.
 */
async function ceilings(ports: ChainsImportPorts, plan: ChainsPlan, cfg: LiveConfig, first: ReadonlySet<string>): Promise<{ full: string[]; leftOut: Set<string>; takenOff: Set<string> }> {
  const written = plan.entries.filter((e) => e.group === 'add' || e.group === 'change');
  const leftOut = new Set<string>();
  const takenOff = new Set<string>();
  if (written.length === 0) return { full: [], leftOut, takenOff };
  const events = ports.events ? await ports.events.events() : [];
  const eventIds = [...new Set(written.map((e) => e.source.eventId))].sort();
  const near = [...new Set(eventIds.flatMap((id) => [id, ...groupOf(events, id).map((e) => e.eventId)]))];
  const bySource = new Map<string, PlacedSource>();
  const before = new Map((await ports.live.sources({ sourceIds: written.map((e) => e.source.sourceId) })).map((s) => [s.sourceId, s]));
  for (const s of await ports.live.sources({ eventIds: near })) bySource.set(s.sourceId, s);
  const moves = (e: ChainsPlanEntry): boolean => {
    const have = before.get(e.source.sourceId);
    return e.group === 'change' && !!have && (have.eventId !== e.source.eventId || (have.city?.key ?? null) !== (e.source.city?.key ?? null));
  };
  // A moving row leaves its old place first; then the unmoved ones, the moving ones and the new ones, which see them all.
  const rank = (e: ChainsPlanEntry) => (e.group === 'add' ? (first.has(e.source.sourceId) ? 2 : 3) : moves(e) ? 1 : 0);
  for (const e of written) if (moves(e)) bySource.delete(e.source.sourceId);
  for (const e of [...written].sort((a, b) => rank(a) - rank(b) || a.source.order - b.source.order)) {
    const { source } = e;
    const have = before.get(source.sourceId);
    const row: PlacedSource = { ...have, ...placed(source) };
    if (rank(e) > 0 && source.videoId && !have?.dead && !have?.hidden && !hasPlace(source, [...bySource.values()], events, cfg)) {
      (e.group === 'add' ? leftOut : takenOff).add(source.sourceId);
      continue;
    }
    bySource.set(source.sourceId, row);
  }
  return { full: eventIds.filter((eventId) => activeSourceCount([...bySource.values()].filter((s) => s.eventId === eventId)) > cfg.maxSourcesPerEvent), leftOut, takenOff };
}

export async function importChains(ports: ChainsImportPorts, run: { apply: boolean; readSource(file: string): unknown }): Promise<ChainsImportResult> {
  const notes: string[] = [];
  let rows: ImportedSource[] = [];
  let first = new Set<string>();
  for (const name of [STREAMS_FILE, WORLD_STREAMS_FILE]) {
    let raw: unknown;
    try {
      raw = run.readSource(name);
    } catch {
      if (name === STREAMS_FILE) return { code: 1, lines: [`${name}: cannot be read`] };
      notes.push(`${name}: not read`);
      continue;
    }
    try {
      rows = mergeChains(rows, chainsFromData(raw));
      if (name === STREAMS_FILE) first = new Set(rows.map((r) => r.sourceId));
    } catch (err) {
      const issues = err instanceof z.ZodError ? err.issues.slice(0, 20).map((i) => `${name}: ${i.path.map(String).join('.') || '(root)'}: ${i.message}`) : [];
      return { code: 1, lines: issues.length ? issues : [`${name}: invalid`] };
    }
  }
  const stored = await ports.sources.read();
  let plan = planChains(rows, stored);
  let off = new Set<string>();
  if (ports.cfg) {
    const { full, leftOut, takenOff } = await ceilings(ports, plan, ports.cfg, first);
    off = takenOff;
    if (full.length) return { code: 1, lines: full.map((eventId) => `chain-full: ${eventId}`), plan };
    if (leftOut.size) {
      plan = planChains(rows.filter((r) => !leftOut.has(r.sourceId)), stored);
      notes.push(`left out, the place has enough TV or cameras: ${leftOut.size}`);
    }
    if (off.size) notes.push(`hidden, no place for their real city: ${off.size}`, ...listed([...off].map((id) => `stream-sources/${id}`)));
  }
  const lines = [...notes, ...chainsReportLines(plan)];
  if (!run.apply) return { code: 0, lines: ['dry run: nothing is written', ...lines], plan };

  const changed = plan.counts.add + plan.counts.change;
  if (changed === 0) return { code: 0, lines: ['applied', ...lines], plan };
  try {
    const version = await ports.live.inTransaction(null, async (tx) => {
      for (const e of plan.entries) {
        if (e.group === 'add') await ports.sources.add(tx, e.source);
        else if (e.group === 'change') await ports.sources.change(tx, e.source);
        if (off.has(e.source.sourceId)) await ports.live.editSource(tx, e.source.sourceId, { hidden: true, hiddenReason: NO_PLACE_REASON });
      }
      const next = await ports.live.bumpVersion(tx);
      await ports.journal.append(tx, {
        actor: { kind: 'system', id: 'import', label: 'import' },
        action: CHAINS_IMPORT_ACTION,
        target: { collection: 'stream-sources', id: 'import' },
        at: ports.clock.now(),
        before: null,
        after: { ...plan.counts },
        revertOf: null,
      });
      const written = plan.entries.filter((e) => e.group === 'add' || e.group === 'change').map((e) => e.source);
      const ids = new Set(written.map((x) => x.sourceId));
      // A moved source leaves its old event: both have changed.
      const eventIds = [...new Set([...written, ...stored.filter((x) => ids.has(x.sourceId))].map((x) => x.eventId))].sort();
      const payload: LiveChangedPayload = { version: next, eventIds };
      await ports.publisher.publish(tx, LIVE_CHANGED_TOPIC, payload);
      return next;
    });
    return { code: 0, lines: ['applied', ...lines], plan, version };
  } catch (err) {
    return { code: 1, lines: [`import failed and was rolled back: ${err instanceof Error ? err.name : 'error'}`] };
  }
}

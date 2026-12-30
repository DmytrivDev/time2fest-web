/**
 * Stream sources services (SPEC-21a FR-LIVE-08 … FR-LIVE-10, FR-LIVE-13), ring 3: channels and blacklist, the candidate
 * queue with its cheap check, approval into a chain. No Payload import, no `Date.now()`: time is the injected clock.
 *
 * - Ids are checked against the patterns first (AC-14): a bad id is `invalid` and YouTube is never asked.
 * - Every YouTube call goes through the SPEC-12 allow rule of its class and is charged BEFORE the request (AC-25):
 *   `videos.list` of candidates → `candidates`, `channels.list` / `playlistItems.list` → `playlists`. A refused,
 *   failed or `quotaExceeded` check leaves the candidate `new` with an empty `checkedAt` (AC-13); `quotaExceeded`
 *   stops the bucket for the quota day (SPEC-12 AC-35).
 * - Network calls run before the write transaction; the writes of one action (rows, journal, event) are ONE
 *   transaction. Every owner / agent change writes one journal row in it (NFR-6); a server change writes one row
 *   when it moves an existing candidate (blacklist cascades are part of the blacklist row; candidates found by the
 *   playlist / search pass of the server write none).
 * - Approve ([П-5], AC-16 … AC-19, AC-23): the SPEC-12 replace write path with the candidate's YouTube fields.
 * - A Facebook live (`addFacebook`, SPEC-21b) lives in the same queue under `fb:<number>`: never checked, never published
 *   without the owner's yes.
 * Logs and alarms carry codes and counts only — never a videoId, a channelId or an agent note.
 */
import { celebrationPlaceIn } from '@time2fest/rules/pages';
import { CANDIDATE_ID_PATTERN, CHANNEL_ID_PATTERN, FOUND_BY, isFacebookId, parseFacebookUrl, PUSH_ONLY_PRIORITY, STREAMS_REASON_MAX, VIDEO_ID_PATTERN, type CandidateReason, type CandidateState, type ChannelKind, STREAMS_DECIDERS, STREAMS_MODES, type StreamsDecider, type StreamsMode, type ChannelState, type FoundBy } from '@time2fest/contracts';
import type { Actor, Journal, RevertHandler, StoredJournalEntry } from '../audit/ports';
import { clockGuess, isTrusted, WEBCAM_KIND } from '../domain/live/autopilot';
import { isSpeech } from '../domain/live/speeches';
import { agentWithinCeilings, capForAgent, chainFull, checkIsFresh, cheapVerdict, mergeOrigin, orderIn, transition, type CandidateActor, type SourceTier } from '../domain/live/candidates';
import { canWatchMore, isPushOnly } from '../domain/live/channels';
import { cityByName, cityMissing, cityOfVideo, type Cities, type City } from '../domain/live/cities';
import { UNKNOWN_ORDER, type LiveConfig } from '../domain/live/config';
import type { LiveEvent } from '../domain/live/moment';
import { type PlaceContext, type PlaceRequest, type Placement, currentMain, groupOf, placeFor } from '../domain/live/placeLimits';
import { citySlugOf, plain } from '../domain/live/places';
import { agentCounterKeys, CEILED_CLASSES, nextDayBoundary, quotaDay, type CallerContext, type CeiledClass } from '../domain/live/quota';
import type { YoutubeVideoState } from '../domain/live/status';
import type { EventPublisher } from '../events/ports';
import type { Alarm, Clock } from '../ports';
import { candidateView, journalCandidate as appendCandidateRow, STREAMS_CANDIDATE_ACTION } from './candidateJournal';
import { videoFields } from './candidateFields';
import { applyLiveAction } from './actions';
import { checkOf, LIVE_CHANGED_TOPIC, type LiveChangedPayload } from './poller';
import { countedCall } from './quotaCall';
import type {
  ChannelSource,
  LiveEventSource,
  LiveSource,
  LiveStore,
  PlaylistSource,
  QuotaStore,
  StoredCandidate,
  StoredStreamChannel,
  StreamsStore,
  Tx,
  VideoStatusSource,
} from './ports';

export { STREAMS_CANDIDATE_ACTION } from './candidateJournal';
export { countedCall, type CountedResult } from './quotaCall';
export const LIVE_APPROVE_ACTION = 'live.approve';
export const STREAMS_CHANNEL_ACTION = 'streams.channel';
export const STREAMS_BLACKLIST_ACTION = 'streams.blacklist';
export const STREAMS_MODE_ACTION = 'streams.mode';
export const STREAMS_DECIDER_ACTION = 'streams.decider';

const CHANNELS = 'stream-channels';
const SOURCES = 'stream-sources';
/** A channel added without a priority: the last one that is still read. */
const DEFAULT_PRIORITY: number = PUSH_ONLY_PRIORITY - 1;
const SYSTEM: Actor = Object.freeze({ kind: 'system', id: 'live-sources', label: 'live-sources' });

export interface SourcesDeps {
  live: LiveStore;
  streams: StreamsStore;
  quota: QuotaStore;
  /** Absent = no YouTube source wired: every check is "not possible" (AC-13), a channel cannot be added. */
  youtube?: VideoStatusSource & ChannelSource & PlaylistSource;
  events: LiveEventSource;
  /** The cities outside the catalog (`data/cities-world.json`); absent = every stream is the event's own city's. */
  cities?: Cities;
  journal: Journal;
  publisher: EventPublisher;
  alarm: Alarm;
  clock: Clock;
  cfg: LiveConfig;
  caller: CallerContext;
}

export type SourcesRefusal = 'invalid' | 'forbidden' | 'not-found' | 'limit' | 'invalid-state' | 'chain-full' | 'unavailable';
export type SourcesResult<T> = { ok: true; value: T } | { ok: false; code: SourcesRefusal; detail?: string };

export interface CandidateOutcome {
  videoId: string;
  state: CandidateState;
  reason?: CandidateReason;
  created: boolean;
}

export interface ChannelOutcome {
  channelId: string;
  state: ChannelState;
  created: boolean;
  /** Candidates added from the first uploads page (AC-12). */
  added: number;
}

const ok = <T>(value: T): SourcesResult<T> => ({ ok: true, value });
const no = <T>(code: SourcesRefusal, detail?: string): SourcesResult<T> => (detail ? { ok: false, code, detail } : { ok: false, code });

const actorOf = (actor: Actor): CandidateActor => (actor.kind === 'owner' ? 'owner' : actor.kind === 'agent' ? 'agent' : 'server');
const byOf = (actor: Actor) => `${actor.kind}:${actor.id}`;

// ---- the cheap check ----

/** A checked id: the video as YouTube returned it (`null` = not returned), or not checked at all. */
type Check = { checked: true; video: YoutubeVideoState | null; at: number } | { checked: false };

/** `videos.list` of the ids in batches of `batchSize`, class `candidates`. Anything but a YouTube id never gets that far. */
async function checkIds(deps: SourcesDeps, given: readonly string[]): Promise<Map<string, Check>> {
  const out = new Map<string, Check>();
  const ids = given.filter((id) => VIDEO_ID_PATTERN.test(id));
  for (let i = 0; i < ids.length; i += deps.cfg.batchSize) {
    const batch = ids.slice(i, i + deps.cfg.batchSize);
    const youtube = deps.youtube;
    const result = youtube ? await countedCall(deps, 'candidates', () => youtube.list(batch)) : ({ ok: false, refusal: 'not-wired' } as const);
    const at = deps.clock.now();
    if (!result.ok) {
      for (const id of batch) out.set(id, { checked: false });
      continue;
    }
    const byId = new Map(result.value.items.map((v) => [v.videoId, v]));
    for (const id of batch) out.set(id, { checked: true, video: byId.get(id) ?? null, at });
  }
  return out;
}

async function blacklistedIds(deps: SourcesDeps, tx?: Tx): Promise<Set<string>> {
  return new Set((await deps.streams.channels({ blacklisted: true }, tx)).map((c) => c.channelId));
}

/** The candidate fields a check writes (AC-7). */
function checkedFields(check: Check): Partial<StoredCandidate> {
  if (!check.checked) return { checkedAt: null };
  const v = check.video;
  if (!v) return { checkedAt: check.at };
  return {
    channelId: v.channelId ?? null,
    ...videoFields(v, check.at),
    checkedAt: check.at,
  };
}

async function journalCandidate(deps: SourcesDeps, tx: Tx, actor: Actor, before: StoredCandidate | null, after: StoredCandidate, revertOf: string | null, extra: Record<string, unknown> = {}) {
  await appendCandidateRow(deps.journal, tx, { actor, at: deps.clock.now(), before, after, revertOf, extra });
}

export interface AddCandidatesInput {
  videoIds: readonly string[];
  origin: FoundBy;
  actor: Actor;
  eventId?: string;
  evidenceUrl?: string;
  note?: string;
  /**
   * SPEC-21b, videos of unknown people: the event of a checked video, or `null` = not worth a row. A video that passes
   * waits (`new`) with that event until the watch offers the best of the place for a verdict; one that does not (or
   * could not be checked) is not stored.
   */
  decide?: (video: YoutubeVideoState) => string | null;
}

/** The checks of the new ids of `input` (network, outside any transaction). */
async function prepareAdd(deps: SourcesDeps, ids: readonly string[]): Promise<Map<string, Check>> {
  const known = new Set((await deps.streams.candidates({ videoIds: ids })).map((c) => c.videoId));
  return checkIds(
    deps,
    ids.filter((id) => !known.has(id)),
  );
}

/** Writes the candidates of one add in `tx` (merge, verdict, agent cap, journal). */
async function writeAdd(deps: SourcesDeps, tx: Tx, input: AddCandidatesInput, ids: readonly string[], checks: ReadonlyMap<string, Check>): Promise<CandidateOutcome[]> {
  const now = deps.clock.now();
  const blacklisted = await blacklistedIds(deps, tx);
  const journalled = input.actor.kind !== 'system';
  const out: CandidateOutcome[] = [];
  for (const videoId of ids) {
    const [have] = await deps.streams.candidates({ videoIds: [videoId] }, tx);
    if (have) {
      // AC-9: one row, the origin joins; the state never changes here.
      const merged = mergeOrigin(have, input.origin);
      if (merged.changed) {
        const next: StoredCandidate = { ...have, foundBy: merged.foundBy };
        await deps.streams.saveCandidate(tx, { videoId, foundBy: merged.foundBy }, byOf(input.actor), now);
        if (journalled) await journalCandidate(deps, tx, input.actor, have, next, null);
      }
      out.push({ videoId, state: have.state, ...(have.reason ? { reason: have.reason } : {}), created: false });
      continue;
    }
    const check = checks.get(videoId) ?? { checked: false };
    const verdict = check.checked ? cheapVerdict(check.video, blacklisted, input.eventId !== undefined) : ({ state: 'new' } as const);
    const decided = input.decide && check.checked && check.video && verdict.state !== 'rejected' ? input.decide(check.video) : null;
    if (input.decide && decided === null) continue;
    const state = decided !== null ? 'new' : input.actor.kind === 'agent' ? capForAgent(verdict.state) : verdict.state;
    const reason = verdict.state === 'rejected' ? verdict.reason : null;
    const row: StoredCandidate = {
      videoId,
      channelId: null,
      foundBy: [input.origin],
      state,
      reason,
      eventId: decided ?? input.eventId ?? null,
      sourceId: null,
      liveBroadcastContent: null,
      scheduledStartTime: null,
      embeddable: null,
      privacyStatus: null,
      ytFetchedAt: null,
      checkedAt: null,
      stateChangedAt: now,
      stateChangedBy: byOf(input.actor),
      evidenceUrl: input.evidenceUrl ?? null,
      note: input.note ?? null,
      ...checkedFields(check),
    };
    await deps.streams.saveCandidate(tx, row, byOf(input.actor), now);
    if (journalled) await journalCandidate(deps, tx, input.actor, null, row, null);
    out.push({ videoId, state, ...(reason ? { reason } : {}), created: true });
  }
  return out;
}

const uniqueIds = (ids: readonly string[]) => [...new Set(ids)];

/**
 * Adds candidates by videoId (AC-9, AC-11, AC-13, AC-14): a bad id → `invalid` with no YouTube call; one cheap check
 * per new id; known ids merge their origin. One transaction for every row of the call.
 */
export async function addCandidates(deps: SourcesDeps, input: AddCandidatesInput): Promise<SourcesResult<CandidateOutcome[]>> {
  if (input.videoIds.length === 0 || input.videoIds.some((id) => !VIDEO_ID_PATTERN.test(id))) return no('invalid', 'video-id');
  if (!FOUND_BY.includes(input.origin)) return no('invalid', 'origin');
  if (input.eventId !== undefined && !(await deps.events.events()).some((e) => e.eventId === input.eventId)) return no('not-found', 'event');
  const ids = uniqueIds(input.videoIds);
  const checks = await prepareAdd(deps, ids);
  return ok(await deps.live.inTransaction(null, (tx) => writeAdd(deps, tx, input, ids, checks)));
}

export interface AddFacebookInput {
  url: string;
  eventId: string;
  actor: Actor;
  city?: string;
  startsAt?: number;
  evidenceUrl?: string;
  note?: string;
}

/**
 * A Facebook live by its address (SPEC-21b). It is always `proposed`: in every mode and setting only the owner's yes puts it
 * on the site. Nothing is asked of Facebook, so title and viewers are unknown: the title is the city and the page name.
 */
export async function addFacebook(deps: SourcesDeps, input: AddFacebookInput): Promise<SourcesResult<CandidateOutcome[]>> {
  const { actor } = input;
  if (actor.kind === 'system') return no('forbidden');
  const address = parseFacebookUrl(input.url);
  if (!address.ok) return no('invalid', address.reason);
  const videoId = address.id;
  const events = await deps.events.events();
  const event = events.find((e) => e.eventId === input.eventId);
  if (!event) return no('not-found', 'event');
  const origin: FoundBy = actor.kind === 'owner' ? 'owner' : 'agent';
  const city = input.city ? cityByName(deps.cities, input.city, event, events) : null;
  return deps.live.inTransaction(null, async (tx) => {
    const now = deps.clock.now();
    const [have] = await deps.streams.candidates({ videoIds: [videoId] }, tx);
    if (have) {
      const merged = mergeOrigin(have, origin);
      if (merged.changed) {
        await deps.streams.saveCandidate(tx, { videoId, foundBy: merged.foundBy }, byOf(actor), now);
        await journalCandidate(deps, tx, actor, have, { ...have, foundBy: merged.foundBy }, null);
      }
      return ok([{ videoId, state: have.state, ...(have.reason ? { reason: have.reason } : {}), created: false }]);
    }
    const row: StoredCandidate = {
      videoId,
      channelId: null,
      foundBy: [origin],
      state: 'proposed',
      reason: null,
      eventId: event.eventId,
      sourceId: null,
      title: [city?.name.uk ?? input.city, address.page].filter(Boolean).join(' · ') || 'Facebook',
      channelTitle: address.page,
      city: city ? { key: city.key, name: city.name } : null,
      liveBroadcastContent: null,
      scheduledStartTime: input.startsAt ?? null,
      embeddable: null,
      privacyStatus: null,
      ytFetchedAt: null,
      // Set, so the pass over unchecked videos leaves it alone.
      checkedAt: now,
      stateChangedAt: now,
      stateChangedBy: byOf(actor),
      evidenceUrl: input.evidenceUrl ?? null,
      note: input.note ?? null,
    };
    await deps.streams.saveCandidate(tx, row, byOf(actor), now);
    await journalCandidate(deps, tx, actor, null, row, null);
    return ok([{ videoId, state: row.state, created: true }]);
  });
}

/**
 * A video a notification named (SPEC-21b): stored unchecked, so the next pass checks many of them in one call. The channel
 * is known from the notification; every other field comes with the check.
 */
export async function addUnchecked(deps: SourcesDeps, videoId: string, channelId: string): Promise<void> {
  if (!VIDEO_ID_PATTERN.test(videoId) || !CHANNEL_ID_PATTERN.test(channelId)) return;
  const input: AddCandidatesInput = { videoIds: [videoId], origin: 'playlist', actor: SYSTEM };
  await deps.live.inTransaction(null, async (tx) => {
    const [added] = await writeAdd(deps, tx, input, input.videoIds, new Map());
    if (added?.created) await deps.streams.saveCandidate(tx, { videoId, channelId }, byOf(SYSTEM), deps.clock.now());
  });
}

/**
 * Checks the candidates left unchecked (AC-13: `new` / `proposed` with an empty `checkedAt`) when the class allows
 * it; a check that fails keeps them as they are. Returns how many were checked.
 */
export async function retryUnchecked(deps: SourcesDeps, limit = deps.cfg.uncheckedPerPass): Promise<number> {
  const waiting = (await deps.streams.candidates({ states: ['new', 'proposed'] })).filter((c) => c.checkedAt === null).slice(0, limit);
  if (waiting.length === 0) return 0;
  const checks = await checkIds(
    deps,
    waiting.map((c) => c.videoId),
  );
  return deps.live.inTransaction(null, async (tx) => {
    const blacklisted = await blacklistedIds(deps, tx);
    const now = deps.clock.now();
    let checked = 0;
    for (const id of checks.keys()) {
      const check = checks.get(id) as Check;
      if (!check.checked) continue;
      const [have] = await deps.streams.candidates({ videoIds: [id] }, tx);
      if (!have || have.checkedAt !== null || (have.state !== 'new' && have.state !== 'proposed')) continue;
      const verdict = cheapVerdict(check.video, blacklisted, have.state === 'proposed');
      const next: StoredCandidate = { ...have, ...checkedFields(check) };
      if (verdict.state === 'rejected' && transition(have.state, 'rejected', 'server').ok) {
        next.state = 'rejected';
        next.reason = verdict.reason;
      }
      await deps.streams.saveCandidate(tx, next, byOf(SYSTEM), now);
      if (next.state !== have.state) await journalCandidate(deps, tx, SYSTEM, have, next, null);
      checked += 1;
    }
    return checked;
  });
}

/**
 * Looks again at waiting candidates that were already checked (SPEC-21b): fresh fields, and what stopped fitting (ended,
 * private, gone) leaves the queue with the server's reason. Returns the rows as they are now.
 */
export async function recheckCandidates(deps: SourcesDeps, videoIds: readonly string[]): Promise<StoredCandidate[]> {
  if (videoIds.length === 0) return [];
  const checks = await checkIds(deps, uniqueIds(videoIds));
  return deps.live.inTransaction(null, async (tx) => {
    const blacklisted = await blacklistedIds(deps, tx);
    const now = deps.clock.now();
    const out: StoredCandidate[] = [];
    for (const [id, check] of checks) {
      if (!check.checked) continue;
      const [have] = await deps.streams.candidates({ videoIds: [id] }, tx);
      if (!have || (have.state !== 'new' && have.state !== 'proposed')) continue;
      const verdict = cheapVerdict(check.video, blacklisted, have.state === 'proposed');
      const next: StoredCandidate = { ...have, ...checkedFields(check) };
      if (verdict.state === 'rejected') {
        next.state = 'rejected';
        next.reason = verdict.reason;
      }
      await deps.streams.saveCandidate(tx, next, byOf(SYSTEM), now);
      if (next.state !== have.state) await journalCandidate(deps, tx, SYSTEM, have, next, null);
      out.push(next);
    }
    return out;
  });
}

/**
 * The server puts a found video into the queue of verdicts with its likeliest event (SPEC-21b): `new` → `proposed`, or an
 * event for one proposed without it. Only what the owner has not touched since the caller looked.
 */
export async function suggestCandidates(deps: SourcesDeps, picks: readonly { candidate: StoredCandidate; eventId: string; city?: City | null }[]): Promise<number> {
  if (picks.length === 0) return 0;
  return deps.live.inTransaction(null, async (tx) => {
    const now = deps.clock.now();
    let moved = 0;
    for (const { candidate, eventId, city } of picks) {
      const [have] = await deps.streams.candidates({ videoIds: [candidate.videoId] }, tx);
      if (!have || have.state !== candidate.state || have.stateChangedBy !== candidate.stateChangedBy || have.eventId !== candidate.eventId) continue;
      if (have.state !== 'proposed' && !transition(have.state, 'proposed', 'server').ok) continue;
      const next: StoredCandidate = { ...have, state: 'proposed', eventId };
      await deps.streams.saveCandidate(tx, { videoId: have.videoId, state: 'proposed', eventId, city: city ? { key: city.key, name: city.name } : null }, byOf(SYSTEM), now);
      await journalCandidate(deps, tx, SYSTEM, have, next, null);
      moved += 1;
    }
    return moved;
  });
}

/** A better video took their place in the queue of verdicts (SPEC-21b): they wait again. Nobody has looked at them yet. */
export async function stepBackCandidates(deps: SourcesDeps, candidates: readonly StoredCandidate[]): Promise<void> {
  if (candidates.length === 0) return;
  await deps.live.inTransaction(null, async (tx) => {
    const now = deps.clock.now();
    for (const c of candidates) {
      const [have] = await deps.streams.candidates({ videoIds: [c.videoId] }, tx);
      if (!have || have.state !== 'proposed' || have.askedAt || have.review || have.stateChangedBy !== c.stateChangedBy || !transition('proposed', 'new', 'server').ok) continue;
      await deps.streams.saveCandidate(tx, { videoId: have.videoId, state: 'new' }, byOf(SYSTEM), now);
      await journalCandidate(deps, tx, SYSTEM, have, { ...have, state: 'new' }, null);
    }
  });
}

// ---- the mode (SPEC-21b) ----

/** The owner sets the mode of the search; one journal row, nothing already published changes. */
export async function setStreamsMode(deps: SourcesDeps, input: { mode: StreamsMode; actor: Actor }): Promise<SourcesResult<{ mode: StreamsMode; before: StreamsMode }>> {
  if (input.actor.kind !== 'owner') return no('forbidden');
  if (!STREAMS_MODES.includes(input.mode)) return no('invalid', 'mode');
  return deps.live.inTransaction(null, async (tx) => {
    const before = await deps.streams.mode(tx);
    if (before !== input.mode) {
      await deps.streams.setMode(tx, input.mode);
      await deps.journal.append(tx, {
        actor: input.actor,
        action: STREAMS_MODE_ACTION,
        target: { collection: 'admin-settings', id: 'streams-mode' },
        at: deps.clock.now(),
        before: { mode: before },
        after: { mode: input.mode },
        revertOf: null,
      });
    }
    return ok({ mode: input.mode, before });
  });
}

// ---- channels (AC-1 … AC-6, AC-12) ----

export interface ChannelFieldsInput {
  name?: string;
  kind?: ChannelKind;
  zones?: string[];
  priority?: number;
}

/** Who decides about waiting videos (owner only): one journal row when it changes. */
export async function setStreamsDecider(deps: SourcesDeps, input: { decider: StreamsDecider; actor: Actor }): Promise<SourcesResult<{ decider: StreamsDecider; before: StreamsDecider }>> {
  if (input.actor.kind !== 'owner') return no('forbidden');
  if (!STREAMS_DECIDERS.includes(input.decider)) return no('invalid', 'decider');
  return deps.live.inTransaction(null, async (tx) => {
    const before = await deps.streams.decider(tx);
    if (before !== input.decider) {
      await deps.streams.setDecider(tx, input.decider);
      await deps.journal.append(tx, {
        actor: input.actor,
        action: STREAMS_DECIDER_ACTION,
        target: { collection: 'admin-settings', id: 'streams-decider' },
        at: deps.clock.now(),
        before: { decider: before },
        after: { decider: input.decider },
        revertOf: null,
      });
    }
    return ok({ decider: input.decider, before });
  });
}

/** Takes one of the `maxWatchedChannels` places (the push-only channels cost no quota and take none). */
const holdsPlace = (c: Pick<StoredStreamChannel, 'state' | 'priority'>): boolean => c.state === 'watched' && !isPushOnly(c);

const channelView = (c: Pick<StoredStreamChannel, 'channelId' | 'name' | 'kind' | 'zones' | 'priority' | 'state'>) => ({
  channelId: c.channelId,
  name: c.name,
  kind: c.kind,
  zones: [...c.zones],
  priority: c.priority,
  state: c.state,
});

export async function journalChannel(deps: SourcesDeps, tx: Tx, actor: Actor, before: StoredStreamChannel | null, after: StoredStreamChannel) {
  await deps.journal.append(tx, {
    actor,
    action: STREAMS_CHANNEL_ACTION,
    target: { collection: CHANNELS, id: after.channelId },
    at: deps.clock.now(),
    before: before ? channelView(before) : null,
    after: channelView(after),
    revertOf: null,
  });
}

/**
 * Adds a channel by channelId (AC-5, AC-6, AC-12): one `channels.list` (`playlists`) — unknown → `not-found`, nothing
 * written; the owner's channel is watched (within `maxWatchedChannels`, else `limit`), the agent's is `proposed`
 * and not watched; the first uploads page (`playlists`) becomes candidates of origin `playlist`.
 */
export async function addChannel(deps: SourcesDeps, input: { channelId: string; actor: Actor; fields?: ChannelFieldsInput; eventId?: string; evidenceUrl?: string; note?: string }): Promise<SourcesResult<ChannelOutcome>> {
  const { channelId, actor } = input;
  if (!CHANNEL_ID_PATTERN.test(channelId)) return no('invalid', 'channel-id');
  if (actor.kind === 'system') return no('forbidden');
  if (input.eventId !== undefined && !(await deps.events.events()).some((e) => e.eventId === input.eventId)) return no('not-found', 'event');
  const [have] = await deps.streams.channels({ channelIds: [channelId] });
  if (have) return ok({ channelId, state: have.state, created: false, added: 0 });
  const watched = actor.kind === 'owner';
  const limited = watched && !isPushOnly({ priority: input.fields?.priority ?? DEFAULT_PRIORITY });
  if (limited && !canWatchMore(await deps.streams.watchedCount(), deps.cfg)) return no('limit');
  const youtube = deps.youtube;
  if (!youtube) return no('unavailable');
  const listed = await countedCall(deps, 'playlists', () => youtube.channels([channelId]));
  if (!listed.ok) return no('unavailable', listed.refusal);
  const found = listed.value.channels.find((c) => c.id === channelId);
  if (!found) return no('not-found');
  const fetchedAt = deps.clock.now();
  const page = await countedCall(deps, 'playlists', async () => {
    const r = await youtube.firstPage(found.uploadsPlaylistId);
    return r.ok ? r : r.reason === 'not-found' ? { ok: true as const, videoIds: [] as string[] } : { error: r.reason };
  });
  const pageIds = page.ok ? uniqueIds(page.value.videoIds.filter((id) => VIDEO_ID_PATTERN.test(id))) : [];
  const checks = await prepareAdd(deps, pageIds);
  return deps.live.inTransaction(null, async (tx) => {
    const [raced] = await deps.streams.channels({ channelIds: [channelId] }, tx);
    if (raced) return ok({ channelId, state: raced.state, created: false, added: 0 });
    if (limited && !canWatchMore(await deps.streams.watchedCount(tx), deps.cfg)) return no<ChannelOutcome>('limit');
    const f = input.fields ?? {};
    const row: StoredStreamChannel = {
      channelId,
      uploadsPlaylistId: found.uploadsPlaylistId,
      uploadsFetchedAt: fetchedAt,
      name: f.name ?? channelId,
      kind: f.kind ?? 'tv',
      zones: f.zones ?? [],
      seasons: [],
      priority: f.priority ?? DEFAULT_PRIORITY,
      state: watched ? 'watched' : 'proposed',
      blacklisted: false,
      blacklistReason: null,
      blacklistSource: null,
      proposedBy: actor.kind === 'agent' ? actor.id : null,
      adminEditedAt: actor.kind === 'owner' ? fetchedAt : null,
      lastPlaylistAt: page.ok ? fetchedAt : null,
      lastSearchAt: null,
    };
    await deps.streams.saveChannel(tx, row);
    await journalChannel(deps, tx, actor, null, row);
    const added = await writeAdd(deps, tx, { videoIds: pageIds, origin: 'playlist', actor, ...(input.eventId ? { eventId: input.eventId } : {}) }, pageIds, checks);
    return ok({ channelId, state: row.state, created: true, added: added.filter((a) => a.created).length });
  });
}

/** An agent proposal refused by the agent's daily ceilings; `retryAfterMs` = until the quota day ends. */
export interface AgentCapped {
  ok: false;
  code: 'agent-capped';
  retryAfterMs: number;
}

export type AgentProposalInput =
  | (({ videoId: string } | { channelId: string }) & { actor: Actor; eventId?: string; evidenceUrl?: string; note?: string })
  | { facebookUrl: string; eventId: string; actor: Actor; city?: string; startsAt?: string; evidenceUrl?: string; note?: string };

/**
 * One proposal of the stream agent (AC-31, AC-37, [П-3], S21-03). Before it runs: under `agent.proposalsPerDay` and
 * inside the agent's share (`AGENT_CLASS_SHARE`) of the `candidates` and `playlists` ceilings, else `agent-capped`.
 * It runs as `addCandidates` (origin `agent`) or `addChannel`, with the YouTube units it spends metered; after it
 * the units actually spent go to `agent:<id>:<class>` (a call that ran costs, whatever the answer), and an accepted
 * proposal (ok) counts one `agent:<id>`. A refused proposal (`invalid`, `not-found`, …) does not use the cap.
 * Concurrent proposals may each pass the check; the per-minute limit bounds that overshoot.
 */
export async function proposeAsAgent(
  deps: SourcesDeps,
  input: AgentProposalInput,
): Promise<SourcesResult<CandidateOutcome[] | ChannelOutcome> | AgentCapped> {
  const { actor } = input;
  if (actor.kind !== 'agent') return no('forbidden');
  const now = deps.clock.now();
  const day = quotaDay(now, deps.cfg.dayTimeZone);
  const keys = agentCounterKeys(actor.id);
  const kind = 'channelId' in input ? 'channel' : 'facebookUrl' in input ? 'facebook' : 'video';
  const [proposals = 0, candidates = 0, playlists = 0] = await deps.quota.usedOf(day, [keys.proposals, keys.candidates, keys.playlists]);
  if (!agentWithinCeilings({ proposals, candidates, playlists }, kind, deps.cfg)) {
    return { ok: false, code: 'agent-capped', retryAfterMs: Math.max(1, nextDayBoundary(now, deps.cfg.dayTimeZone) - now) };
  }
  const spent: Record<CeiledClass, number> = { candidates: 0, playlists: 0 };
  const quota = deps.quota;
  const metered: SourcesDeps = {
    ...deps,
    quota: {
      read: (d) => quota.read(d),
      usedOf: (d, k) => quota.usedOf(d, k),
      markExceeded: (d, b, u) => quota.markExceeded(d, b, u),
      mark80: (d, b, a) => quota.mark80(d, b, a),
      charge: (d, key, units) => {
        if (key === 'candidates' || key === 'playlists') spent[key] += Math.max(1, Math.ceil(units));
        return quota.charge(d, key, units);
      },
    },
  };
  const extras = {
    ...(input.eventId !== undefined ? { eventId: input.eventId } : {}),
    ...(input.evidenceUrl !== undefined ? { evidenceUrl: input.evidenceUrl } : {}),
    ...(input.note !== undefined ? { note: input.note } : {}),
  };
  try {
    const result =
      'facebookUrl' in input
        ? await addFacebook(deps, { url: input.facebookUrl, actor, ...extras, eventId: input.eventId, ...(input.city !== undefined ? { city: input.city } : {}), ...(input.startsAt !== undefined ? { startsAt: Date.parse(input.startsAt) } : {}) })
        : 'channelId' in input
        ? await addChannel(metered, { channelId: input.channelId, actor, ...extras })
        : await addCandidates(metered, { videoIds: [input.videoId], origin: 'agent', actor, ...extras });
    if (result.ok) await quota.charge(day, keys.proposals, 1);
    return result;
  } finally {
    for (const cls of CEILED_CLASSES) if (spent[cls] > 0) await quota.charge(day, keys[cls], spent[cls]);
  }
}

/** Owner edit of a channel (AC-1): fields and `watched` / `off`; entering `watched` respects the limit (AC-6). */
export async function editChannel(deps: SourcesDeps, input: { channelId: string; actor: Actor; fields: ChannelFieldsInput; state?: 'watched' | 'off' }): Promise<SourcesResult<ChannelOutcome>> {
  if (input.actor.kind !== 'owner') return no('forbidden');
  if (!CHANNEL_ID_PATTERN.test(input.channelId)) return no('invalid', 'channel-id');
  return setChannel(deps, input.channelId, input.actor, (c) => ({ ...c, ...definedFields(input.fields), ...(input.state ? { state: input.state } : {}) }));
}

/** The owner approves a channel the agent proposed (AC-12): `proposed` → `watched` within the limit. */
export async function approveChannel(deps: SourcesDeps, input: { channelId: string; actor: Actor }): Promise<SourcesResult<ChannelOutcome>> {
  if (input.actor.kind !== 'owner') return no('forbidden');
  if (!CHANNEL_ID_PATTERN.test(input.channelId)) return no('invalid', 'channel-id');
  return setChannel(deps, input.channelId, input.actor, (c) => (c.state === 'proposed' ? { ...c, state: 'watched' } : null));
}

function definedFields(f: ChannelFieldsInput): Partial<StoredStreamChannel> {
  return Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined)) as Partial<StoredStreamChannel>;
}

async function setChannel(deps: SourcesDeps, channelId: string, actor: Actor, change: (c: StoredStreamChannel) => StoredStreamChannel | null): Promise<SourcesResult<ChannelOutcome>> {
  return deps.live.inTransaction(null, async (tx) => {
    const [have] = await deps.streams.channels({ channelIds: [channelId] }, tx);
    if (!have) return no<ChannelOutcome>('not-found');
    const next = change(have);
    if (next === null) return no<ChannelOutcome>('invalid-state');
    if (JSON.stringify(channelView(next)) === JSON.stringify(channelView(have))) return ok({ channelId, state: have.state, created: false, added: 0 });
    if (holdsPlace(next) && !holdsPlace(have) && !canWatchMore(await deps.streams.watchedCount(tx), deps.cfg)) return no<ChannelOutcome>('limit');
    const row = { ...next, adminEditedAt: deps.clock.now() };
    await deps.streams.saveChannel(tx, row);
    await journalChannel(deps, tx, actor, have, row);
    return ok({ channelId, state: row.state, created: false, added: 0 });
  });
}

// ---- blacklist (AC-2 … AC-4) ----

export interface BlacklistOutcome {
  channelId: string;
  blacklisted: boolean;
  /** Candidates moved to `rejected/blacklisted` (AC-4). */
  rejected: number;
}

const BLACKLIST_REASON_MAX = STREAMS_REASON_MAX;

/**
 * Puts a channel on the blacklist or takes it off (AC-2), with the reason and one journal row. Blacklisting moves its
 * `new` / `proposed` candidates to `rejected/blacklisted` in the same transaction and leaves approved sources as they
 * are (AC-4). An unknown channel gets a row of its own (state `off`). Unblacklisting does not requeue anything.
 */
export async function setBlacklist(deps: SourcesDeps, input: { channelId: string; blacklisted: boolean; reason: string; actor: Actor }, tx: Tx | null = null, revertOf: string | null = null): Promise<SourcesResult<BlacklistOutcome>> {
  if (input.actor.kind !== 'owner') return no('forbidden');
  if (!CHANNEL_ID_PATTERN.test(input.channelId)) return no('invalid', 'channel-id');
  const reason = input.reason.trim();
  if (reason.length === 0 || reason.length > BLACKLIST_REASON_MAX) return no('invalid', 'reason');
  return deps.live.inTransaction(tx, async (t) => {
    const { channelId, actor } = input;
    const now = deps.clock.now();
    const [have] = await deps.streams.channels({ channelIds: [channelId] }, t);
    if ((have?.blacklisted ?? false) === input.blacklisted) return ok({ channelId, blacklisted: input.blacklisted, rejected: 0 });
    await deps.streams.saveChannel(t, {
      channelId,
      ...(have ? {} : { state: 'off' as const }),
      blacklisted: input.blacklisted,
      blacklistReason: input.blacklisted ? reason : null,
      blacklistSource: input.blacklisted ? 'admin' : null,
      adminEditedAt: now,
    });
    const cascaded: { videoId: string; state: CandidateState }[] = [];
    if (input.blacklisted) {
      for (const c of await deps.streams.candidates({ channelId, states: ['new', 'proposed'] }, t)) {
        if (!transition(c.state, 'rejected', 'server').ok) continue;
        await deps.streams.saveCandidate(t, { videoId: c.videoId, state: 'rejected', reason: 'blacklisted' }, byOf(actor), now);
        cascaded.push({ videoId: c.videoId, state: c.state });
      }
    }
    await deps.journal.append(t, {
      actor,
      action: STREAMS_BLACKLIST_ACTION,
      target: { collection: CHANNELS, id: channelId },
      at: now,
      before: { channelId, blacklisted: have?.blacklisted ?? false, exists: have !== undefined },
      after: { channelId, blacklisted: input.blacklisted, reason, cascaded },
      revertOf,
    });
    return ok({ channelId, blacklisted: input.blacklisted, rejected: cascaded.length });
  });
}

// ---- owner decisions on candidates (AC-8) ----

async function moveCandidate(
  deps: SourcesDeps,
  input: { videoId: string; actor: Actor; to: CandidateState; reason: CandidateReason | null; note?: string },
): Promise<SourcesResult<CandidateOutcome>> {
  if (input.actor.kind !== 'owner') return no('forbidden');
  if (!CANDIDATE_ID_PATTERN.test(input.videoId)) return no('invalid', 'video-id');
  return deps.live.inTransaction(null, async (tx) => {
    const [have] = await deps.streams.candidates({ videoIds: [input.videoId] }, tx);
    if (!have) return no<CandidateOutcome>('not-found');
    if (!transition(have.state, input.to, actorOf(input.actor)).ok) return no<CandidateOutcome>('invalid-state');
    const next: StoredCandidate = { ...have, state: input.to, reason: input.reason };
    await deps.streams.saveCandidate(tx, { videoId: have.videoId, state: next.state, reason: next.reason }, byOf(input.actor), deps.clock.now());
    await journalCandidate(deps, tx, input.actor, have, next, null, input.note ? { note: input.note } : {});
    return ok({ videoId: have.videoId, state: next.state, ...(next.reason ? { reason: next.reason } : {}), created: false });
  });
}

/** The owner rejects a `new` / `proposed` candidate with a reason (journalled; the stored reason is `owner`). */
export async function rejectCandidate(deps: SourcesDeps, input: { videoId: string; actor: Actor; reason: string }): Promise<SourcesResult<CandidateOutcome>> {
  const reason = input.reason.trim();
  if (reason.length === 0 || reason.length > BLACKLIST_REASON_MAX) return no('invalid', 'reason');
  return moveCandidate(deps, { videoId: input.videoId, actor: input.actor, to: 'rejected', reason: 'owner', note: reason });
}

/** The owner returns a `rejected` candidate to the queue (`new`). */
export async function requeueCandidate(deps: SourcesDeps, input: { videoId: string; actor: Actor }): Promise<SourcesResult<CandidateOutcome>> {
  return moveCandidate(deps, { videoId: input.videoId, actor: input.actor, to: 'new', reason: null });
}

/** The agent moves a `new` candidate to `proposed` for an event (AC-8 row 2). */
export async function proposeCandidate(deps: SourcesDeps, input: { videoId: string; actor: Actor; eventId: string }): Promise<SourcesResult<CandidateOutcome>> {
  if (input.actor.kind === 'system') return no('forbidden');
  if (!CANDIDATE_ID_PATTERN.test(input.videoId)) return no('invalid', 'video-id');
  if (!(await deps.events.events()).some((e) => e.eventId === input.eventId)) return no('not-found', 'event');
  return deps.live.inTransaction(null, async (tx) => {
    const [have] = await deps.streams.candidates({ videoIds: [input.videoId] }, tx);
    if (!have) return no<CandidateOutcome>('not-found');
    if (!transition(have.state, 'proposed', actorOf(input.actor)).ok) return no<CandidateOutcome>('invalid-state');
    const next: StoredCandidate = { ...have, state: 'proposed', eventId: input.eventId };
    await deps.streams.saveCandidate(tx, { videoId: have.videoId, state: 'proposed', eventId: input.eventId }, byOf(input.actor), deps.clock.now());
    await journalCandidate(deps, tx, input.actor, have, next, null);
    return ok({ videoId: have.videoId, state: 'proposed', created: false });
  });
}

// ---- approve (AC-16 … AC-19, AC-23) ----

export interface ApproveOutcome {
  videoId: string;
  eventId: string;
  sourceId: string;
  version: number;
  /** A `videos.list` was made because the candidate's check was older than `candidateFreshMs` (AC-17). */
  rechecked: boolean;
  /** The title of what was taken off to make room (`makeRoom`). */
  replaced?: string;
}

/** The source id of an approved candidate: one per event and video (`src_<event>_<videoId>`, like `data/streams.json`). */
export function approvedSourceId(eventId: string, videoId: string): string {
  return `src_${eventId.replace(/^evt_/, '')}_${videoId.replace(':', '-')}`;
}

/** The tier of a channel's video in the chain. */
export function tierOf(channel: StoredStreamChannel | undefined): SourceTier {
  if (channel?.kind === WEBCAM_KIND) return 'webcam';
  if (!channel || !isTrusted(channel)) return 'unknown';
  return isPushOnly(channel) ? 'push-only' : 'known';
}

const SOURCE_KINDS: ReadonlySet<string> = new Set(['webcam', 'tv']);

function videoOf(c: StoredCandidate): YoutubeVideoState {
  return {
    videoId: c.videoId,
    ...(c.channelId ? { channelId: c.channelId } : {}),
    liveBroadcastContent: c.liveBroadcastContent,
    privacyStatus: c.privacyStatus,
    embeddable: c.embeddable,
    scheduledStartTime: c.scheduledStartTime != null ? new Date(c.scheduledStartTime).toISOString() : null,
  };
}

/** A source leaves its place for a better one (`placeLimits.ts`): its video waits again, one without a candidate is hidden. */
async function takeOut(deps: SourcesDeps, tx: Tx, source: LiveSource): Promise<void> {
  const { sourceId, eventId } = source;
  const [candidate] = await deps.streams.candidates({ sourceIds: [sourceId], states: ['approved', 'active'] }, tx);
  if (candidate) return revertApproval(deps, tx, SYSTEM, candidate, { videoId: candidate.videoId, sourceId, eventId, state: 'proposed', previousEventId: eventId }, null);
  const result = await applyLiveAction({ ...deps, store: deps.live }, tx, SYSTEM, { action: 'hide', eventId, sourceId, reason: 'place-taken' });
  if (!result.ok) throw new Error(`streams: no place, ${result.reason}`);
}

/** The order a new video of this tier begins with: enough to know its class and whose it is. */
export const firstOrder = (tier: SourceTier): number => orderIn(tier, []);

/**
 * The sources of the country's events at one midnight, and which of them the owner added by hand: his own link, or a source
 * without a candidate he added or edited. His yes to a video the server found does not make it his.
 */
export async function placesAt(deps: SourcesDeps, eventIds: readonly string[], tx?: Tx): Promise<{ sources: LiveSource[]; shown: StoredCandidate[]; byHand: Set<string> }> {
  const sources = await deps.live.sources({ eventIds }, tx);
  const shown = sources.length ? await deps.streams.candidates({ sourceIds: sources.map((s) => s.sourceId), states: ['approved', 'active'] }, tx) : [];
  return { sources, shown, byHand: new Set(sources.filter((s) => { const c = shown.find((x) => x.sourceId === s.sourceId); return c ? c.foundBy.includes('owner') : s.adminEdited === true; }).map((s) => s.sourceId)) };
}

/** The context of `placeFor` for these sources. */
export const placeContext = (deps: SourcesDeps, events: readonly LiveEvent[], byHand: ReadonlySet<string>): PlaceContext => ({
  events,
  byHand,
  population: (key) => deps.cities?.byKey(key)?.pop ?? 0,
  now: deps.clock.now(),
  cfg: deps.cfg,
});

/** The city of a candidate at its event: its title's, else its channel's own, else the one the judge saw (`city`). */
export const cityOf = (deps: SourcesDeps, c: Pick<StoredCandidate, 'videoId' | 'title' | 'channelTitle' | 'eventId' | 'city'>, channel: Pick<StoredStreamChannel, 'name'> | null | undefined, events: readonly LiveEvent[]): City | null => {
  const event = events.find((e) => e.eventId === c.eventId);
  if (!event) return null;
  const texts = [c.title, channel?.name ?? c.channelTitle];
  const seen = c.city ? (deps.cities?.byKey(c.city.key) ?? null) : null;
  // The name of a Facebook page names no place: its city is what the proposal said.
  if (isFacebookId(c.videoId)) return seen;
  return cityOfVideo(deps.cities, texts, event, events) ?? (seen && seen.iso === event.country && cityMissing(deps.cities, texts, event, events) ? seen : null);
};

/** The tier of a candidate's source: a Facebook live is always the last one. */
export const tierOfCandidate = (c: Pick<StoredCandidate, 'videoId' | 'title'>, channel: StoredStreamChannel | undefined): SourceTier => {
  if (isFacebookId(c.videoId)) return 'facebook';
  return channel?.kind !== WEBCAM_KIND && isSpeech(c.title) ? 'speech' : tierOf(channel);
};
const platformOf = (videoId: string): 'youtube' | 'facebook' => (isFacebookId(videoId) ? 'facebook' : 'youtube');

/** What `placeFor` is asked for a candidate at its event. */
export const placeRequestOf = (deps: SourcesDeps, c: StoredCandidate, channel: StoredStreamChannel | undefined, events: readonly LiveEvent[]): PlaceRequest & { city: City | null } => ({
  eventId: c.eventId as string,
  city: cityOf(deps, c, channel, events),
  order: firstOrder(tierOfCandidate(c, channel)),
  platform: platformOf(c.videoId),
});

/** Of these candidates, the videos whose event rests on a guess of their city's clock (`clockGuess`). */
export async function clockGuesses(deps: SourcesDeps, rows: readonly StoredCandidate[], events: readonly LiveEvent[]): Promise<Set<string>> {
  const asked = rows.filter((c) => c.state === 'proposed' && c.eventId !== null);
  const ids = [...new Set(asked.flatMap((c) => c.channelId ?? []))];
  const channels = new Map((ids.length ? await deps.streams.channels({ channelIds: ids }) : []).map((c) => [c.channelId, c]));
  return new Set(
    asked.flatMap((c) => {
      const channel = channels.get(c.channelId ?? '');
      return clockGuess(cityOf(deps, c, channel, events), c.eventId as string, events, channel?.eventIds) ? [c.videoId] : [];
    }),
  );
}

/** The place of a candidate under the owner's limits; one stranger's channel shows one stream of an event. */
async function placeOfCandidate(deps: SourcesDeps, c: StoredCandidate, channel: StoredStreamChannel | undefined, events: readonly LiveEvent[], tx?: Tx): Promise<Placement<LiveSource> & { city: City | null }> {
  const eventId = c.eventId as string;
  const ask = placeRequestOf(deps, c, channel, events);
  const { city } = ask;
  const { sources, shown, byHand } = await placesAt(deps, groupOf(events, eventId).map((e) => e.eventId), tx);
  if (tierOfCandidate(c, channel) === 'unknown' && c.channelId !== null && shown.some((x) => x.channelId === c.channelId && x.eventId === eventId)) return { ok: false, city };
  return { ...placeFor(ask, sources, placeContext(deps, events, byHand)), city };
}

/**
 * The owner approves a candidate for an event ([П-5]): a fresh check (≤ `candidateFreshMs`) is written into the new
 * source with its fetch time, else exactly one `videos.list` of the id runs first (a refused or failed call queues the
 * usual ad-hoc check instead). In ONE transaction: the source after the event's last one, version + 1, one
 * `live.approve` row, one `live.changed`, the candidate `approved` with its event and source. A second approve is
 * `invalid-state`; a chain with `maxSourcesPerEvent` active sources is `chain-full` with nothing written.
 * Its place in the chain is by who shows it (SPEC-21b, `orderIn`): a channel of our list, the push-only list, an unknown
 * person, a webcam; so an official celebration found late still becomes the main one.
 * The owner's own yes passes the limits of a place; only the whole chain can be full for it. With `makeRoom` the weakest
 * source of a stranger leaves in the same transaction when the place or the chain is full (`replaced`, `leavesFor`).
 * A Facebook live is the owner's yes only; nothing is taken off for it, and a second one in the country at that midnight is
 * `chain-full` even for him. An event that is a guess of the city's clock (`clockGuess`) is never published by itself.
 * `auto` = the autopilot approves (actor system): only a fresh check that still fits is published, and only while the
 * mode is `auto` — read again inside the transaction, so «стоп» wins over a pass already running.
 */
export async function approveCandidate(deps: SourcesDeps, input: { videoId: string; eventId: string; actor: Actor; reason?: string; auto?: boolean; judge?: boolean; makeRoom?: boolean }): Promise<SourcesResult<ApproveOutcome>> {
  const auto = input.auto === true;
  if (input.actor.kind !== (auto ? 'system' : 'owner')) return no('forbidden');
  const mover: CandidateActor = auto ? 'auto' : 'owner';
  const facebook = isFacebookId(input.videoId);
  if (auto && facebook) return no('forbidden', 'facebook');
  if (!CANDIDATE_ID_PATTERN.test(input.videoId)) return no('invalid', 'video-id');
  const reason = input.reason?.trim();
  if (reason !== undefined && reason.length > BLACKLIST_REASON_MAX) return no('invalid', 'reason');
  const [first] = await deps.streams.candidates({ videoIds: [input.videoId] });
  if (!first) return no('not-found');
  if (!transition(first.state, 'approved', mover).ok) return no('invalid-state');
  if (!(await deps.events.events()).some((e) => e.eventId === input.eventId)) return no('not-found', 'event');
  const channelOf = async (channelId: string | null, tx?: Tx): Promise<StoredStreamChannel | undefined> => (channelId ? (await deps.streams.channels({ channelIds: [channelId] }, tx))[0] : undefined);
  /** The limits of a place bind the server only; the owner's own yes is stopped by the whole chain alone. */
  const full = (own: readonly LiveSource[], tier: SourceTier) => tier !== 'webcam' && tier !== 'facebook' && chainFull(own, deps.cfg);
  const events = await deps.events.events();
  const place = (c: StoredCandidate, channel: StoredStreamChannel | undefined, tx?: Tx) => placeOfCandidate(deps, { ...c, eventId: input.eventId }, channel, events, tx);
  const firstChannel = await channelOf(first.channelId);
  const firstTier = tierOfCandidate(first, firstChannel);
  // The autopilot never publishes an unknown person's video by itself; the judge may (`judge`).
  if (auto && !input.judge && firstTier === 'unknown') return no('forbidden', 'unknown-channel');
  if (auto ? !(await place(first, firstChannel)).ok : !input.makeRoom && full(await deps.live.sources({ eventIds: [input.eventId] }), firstTier)) return no('chain-full');

  let fresh: { video: YoutubeVideoState | null; at: number } | null = null;
  let rechecked = false;
  if (facebook) fresh = null;
  else if (checkIsFresh(first.ytFetchedAt, deps.clock.now(), deps.cfg)) fresh = { video: videoOf(first), at: first.ytFetchedAt as number };
  else {
    const check = (await checkIds(deps, [input.videoId])).get(input.videoId);
    rechecked = deps.youtube !== undefined;
    if (check?.checked) fresh = { video: check.video, at: check.at };
  }
  if (auto) {
    const v = fresh?.video;
    if (!v || v.privacyStatus !== 'public' || v.embeddable !== true || (v.liveBroadcastContent !== 'live' && v.liveBroadcastContent !== 'upcoming')) return no('unavailable', 'check');
  }

  return deps.live.inTransaction(null, async (tx) => {
    const now = deps.clock.now();
    await deps.live.state(tx);
    const [have] = await deps.streams.candidates({ videoIds: [input.videoId] }, tx);
    if (!have) return no<ApproveOutcome>('not-found');
    if (!transition(have.state, 'approved', mover).ok) return no<ApproveOutcome>('invalid-state');
    // The judge's yes (`judge`) acts in the setting `night` and in every mode but `off`; the autopilot in `auto` only.
    if (auto) {
      const mode = await deps.streams.mode(tx);
      if (input.judge ? mode === 'off' || (await deps.streams.decider(tx)) !== 'night' : mode !== 'auto') return no<ApproveOutcome>('forbidden', 'mode');
    }
    let own = await deps.live.sources({ eventIds: [input.eventId] }, tx);
    const channel = await channelOf(have.channelId, tx);
    const tier = tierOfCandidate(have, channel);
    const spot = await place(have, channel, tx);
    let replaced: string | undefined;
    if (auto) {
      if (clockGuess(spot.city, input.eventId, events, channel?.eventIds)) return no<ApproveOutcome>('forbidden', 'clock-guess');
      if (!spot.ok) return no<ApproveOutcome>('chain-full');
      for (const s of spot.out) await takeOut(deps, tx, s);
      own = own.filter((s) => !spot.out.some((o) => o.sourceId === s.sourceId));
    }
    if (facebook) {
      const group = groupOf(events, input.eventId).map((e) => e.eventId);
      const others = (await deps.live.sources({ eventIds: group }, tx)).filter((s) => s.platform === 'facebook' && s.dead !== true && s.hidden !== true && s.override !== 'hidden' && s.override !== 'ended');
      if (others.length) return no<ApproveOutcome>('chain-full', 'facebook');
    } else if (!auto && input.makeRoom) {
      const there = await placesAt(deps, groupOf(events, input.eventId).map((e) => e.eventId), tx);
      const out = leavesFor(deps, { eventId: input.eventId, city: spot.city, order: firstOrder(tier) }, there, events, (rest) => full(rest.filter((s) => s.eventId === input.eventId), tier));
      for (const s of out) await takeOut(deps, tx, s);
      own = own.filter((s) => !out.some((o) => o.sourceId === s.sourceId));
      const [gone] = out;
      if (gone) replaced = there.shown.find((c) => c.sourceId === gone.sourceId)?.title ?? gone.name ?? gone.videoId ?? gone.sourceId;
    }
    if (full(own, tier)) return no<ApproveOutcome>('chain-full');
    const sourceId = approvedSourceId(input.eventId, input.videoId);
    const [taken] = await deps.live.sources({ sourceIds: [sourceId] }, tx);
    if (taken) return no<ApproveOutcome>('invalid', 'source-exists');
    const order = orderIn(tier, own);
    // «Париж · Єлисейські Поля», not «Париж · Franceinfo»: the place the video names, when it is one of the known ones.
    const placeCity = citySlugOf(input.eventId);
    const celebrated = !facebook && !spot.city && have.title ? celebrationPlaceIn(plain(have.title), placeCity) : undefined;
    await deps.live.insertSource(tx, {
      sourceId,
      eventId: input.eventId,
      platform: platformOf(input.videoId),
      videoId: input.videoId,
      order,
      status: facebook ? 'expected' : 'possible',
      adminEditedAt: now,
      ...(channel ? { name: celebrated ?? channel.name, kind: SOURCE_KINDS.has(channel.kind) ? channel.kind : 'main' } : {}),
      // «Барселона · betevé»: the event is Madrid's, the stream is not.
      ...(spot.city ? { city: { key: spot.city.key, name: spot.city.name }, name: [spot.city.name.uk, channel?.name].filter(Boolean).join(' · ') } : {}),
      ...(facebook ? { name: have.title ?? 'Facebook' } : {}),
    });
    if (facebook) {
      // Its start is all that is known; from here the clock alone moves it (`facebookStatus`).
      await deps.live.applyChecks(tx, [{ sourceId, youtube: null, verdict: { status: 'expected', startsAt: have.scheduledStartTime, dead: false, deadReason: null } }]);
    } else if (fresh) {
      const [inserted] = await deps.live.sources({ sourceIds: [sourceId] }, tx);
      const check = checkOf(inserted as LiveSource, fresh.video ?? undefined, now, deps.cfg);
      await deps.live.applyChecks(tx, [{ ...check, ...(check.youtube ? { youtube: { ...check.youtube, fetchedAt: fresh.at } } : {}), lastChecked: fresh.at }]);
    } else await deps.live.addPendingCheck({ sourceId, at: now }, tx);
    // The judge looks afterwards at what the autopilot took from the push-only list by itself; any other yes ends that.
    const review = { ...have.review, check: undefined, doubt: undefined, relooks: undefined };
    const watched = auto && !input.judge && tier === 'push-only';
    const kept = watched ? { ...review, acted: undefined, actedAt: undefined, check: true as const } : have.review ? review : null;
    const next: StoredCandidate = { ...have, state: 'approved', eventId: input.eventId, sourceId, autoPublished: auto, review: kept, ...(rechecked && fresh ? checkedFields({ checked: true, video: fresh.video, at: fresh.at }) : {}) };
    await deps.streams.saveCandidate(tx, next, byOf(input.actor), now);
    const version = await deps.live.bumpVersion(tx);
    await deps.journal.append(tx, {
      actor: input.actor,
      action: LIVE_APPROVE_ACTION,
      target: { collection: SOURCES, id: sourceId },
      at: now,
      before: { videoId: input.videoId, state: have.state, eventId: have.eventId ?? null },
      after: { videoId: input.videoId, eventId: input.eventId, sourceId, state: 'approved', ...(auto ? { auto: true } : {}), ...(reason ? { reason } : {}) },
      revertOf: null,
    });
    const payload: LiveChangedPayload = { version, eventIds: [input.eventId] };
    await deps.publisher.publish(tx, LIVE_CHANGED_TOPIC, payload);
    return ok({ videoId: input.videoId, eventId: input.eventId, sourceId, version, rechecked, ...(replaced !== undefined ? { replaced } : {}) });
  });
}

/**
 * What leaves for a video the owner said yes to: what `placeFor` would take off, else the weakest stranger's source whose
 * leaving frees the place, and one of the same event more while the chain is full. Never what the owner added or what the
 * country watches now; when nobody fits, nothing leaves and the video stands beside the others.
 */
function leavesFor(
  deps: SourcesDeps,
  ask: PlaceRequest,
  there: { sources: readonly LiveSource[]; byHand: ReadonlySet<string> },
  events: readonly LiveEvent[],
  chainIsFull: (rest: readonly LiveSource[]) => boolean,
): LiveSource[] {
  const ctx = placeContext(deps, events, there.byHand);
  const group = groupOf(events, ask.eventId);
  const near = group.some((e) => Math.abs(ctx.now - e.moment) <= deps.cfg.mainFreezeMs);
  const watched = near ? currentMain(there.sources, group) : undefined;
  const weak = there.sources.filter((s) => !!s.videoId && (s.order ?? 0) >= UNKNOWN_ORDER && s !== watched && !there.byHand.has(s.sourceId)).sort((a, b) => (b.order ?? 0) - (a.order ?? 0));
  const place = placeFor(ask, there.sources, ctx);
  const one = place.ok ? undefined : weak.find((s) => placeFor(ask, there.sources.filter((x) => x !== s), ctx).ok);
  const out = place.ok ? [...place.out] : one ? [one] : [];
  const rest = there.sources.filter((s) => !out.includes(s));
  if (chainIsFull(rest)) {
    const last = weak.find((s) => s.eventId === ask.eventId && !out.includes(s) && !chainIsFull(rest.filter((x) => x !== s)));
    if (last) out.push(last);
  }
  return out;
}

// ---- revert (AC-2, AC-8, AC-19) ----

const text = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

function unreadable(): never {
  throw new Error('streams revert: unreadable journal row');
}

/** The target's current value in the shape of the entry's `after`; `null` = this row cannot be reverted. */
async function currentOf(deps: SourcesDeps, tx: Tx, entry: StoredJournalEntry): Promise<Record<string, unknown> | null> {
  const after = entry.after;
  if (!after || !entry.before || entry.revertOf) return null;
  if (entry.action === STREAMS_BLACKLIST_ACTION) {
    const channelId = text(after.channelId);
    if (!channelId) return null;
    const [c] = await deps.streams.channels({ channelIds: [channelId] }, tx);
    return { channelId, blacklisted: c?.blacklisted ?? false, reason: after.blacklisted ? (c?.blacklistReason ?? null) : after.reason, cascaded: after.cascaded };
  }
  const videoId = text(after.videoId);
  if (!videoId) return null;
  const [c] = await deps.streams.candidates({ videoIds: [videoId] }, tx);
  if (!c) return null;
  if (entry.action === STREAMS_CANDIDATE_ACTION) return { ...candidateView(c), ...(after.note !== undefined ? { note: after.note } : {}) };
  // live.approve: the source still in place and the candidate still approved for it.
  const sourceId = text(after.sourceId);
  if (!sourceId || c.sourceId !== sourceId) return null;
  const [source] = await deps.live.sources({ sourceIds: [sourceId] }, tx);
  if (!source) return null;
  return { videoId, eventId: source.eventId, sourceId, state: c.state, ...(after.auto !== undefined ? { auto: after.auto } : {}), ...(after.reason !== undefined ? { reason: after.reason } : {}) };
}

async function revertOne(deps: SourcesDeps, tx: Tx, entry: StoredJournalEntry, actor: Actor): Promise<void> {
  const before = entry.before ?? unreadable();
  const after = entry.after ?? unreadable();
  const now = deps.clock.now();
  if (entry.action === STREAMS_BLACKLIST_ACTION) {
    const channelId = text(before.channelId) ?? unreadable();
    const result = await setBlacklist(deps, { channelId, blacklisted: before.blacklisted === true, reason: `revert ${entry.id}`, actor }, tx, entry.id);
    if (!result.ok) throw new Error(`streams revert refused: ${result.code}`);
    // The candidates the blacklisting rejected go back to their state when they are still rejected for it.
    const cascaded = Array.isArray(after.cascaded) ? (after.cascaded as { videoId?: unknown; state?: unknown }[]) : [];
    for (const item of cascaded) {
      const videoId = text(item.videoId);
      const state = text(item.state) as CandidateState | null;
      if (!videoId || !state) continue;
      const [c] = await deps.streams.candidates({ videoIds: [videoId] }, tx);
      if (!c || c.state !== 'rejected' || c.reason !== 'blacklisted' || !transition(c.state, state, 'revert', state).ok) continue;
      await deps.streams.saveCandidate(tx, { videoId, state, reason: null }, byOf(actor), now);
    }
    return;
  }
  const videoId = text(after.videoId) ?? unreadable();
  const [have] = await deps.streams.candidates({ videoIds: [videoId] }, tx);
  if (!have) unreadable();
  const state = (text(before.state) as CandidateState | null) ?? unreadable();
  if (have.state !== state && !transition(have.state, state, 'revert', state).ok) throw new Error('streams revert refused: invalid-state');
  if (entry.action === STREAMS_CANDIDATE_ACTION) {
    const foundBy = Array.isArray(before.foundBy) ? (before.foundBy as FoundBy[]) : have.foundBy;
    const next: StoredCandidate = { ...have, state, reason: (text(before.reason) as CandidateReason | null) ?? null, eventId: text(before.eventId), foundBy };
    await deps.streams.saveCandidate(tx, next, byOf(actor), now);
    await journalCandidate(deps, tx, actor, have, next, entry.id);
    return;
  }
  // live.approve (AC-19)
  const sourceId = text(after.sourceId) ?? unreadable();
  const eventId = text(after.eventId) ?? unreadable();
  await revertApproval(deps, tx, actor, have, { videoId, sourceId, eventId, state, previousEventId: text(before.eventId) }, entry.id);
}

/** The source leaves the chain, version + 1, one `live.changed`, the candidate's previous state, one journal row. */
export async function revertApproval(
  deps: SourcesDeps,
  tx: Tx,
  actor: Actor,
  have: StoredCandidate,
  to: { videoId: string; sourceId: string; eventId: string; state: CandidateState; previousEventId: string | null },
  revertOf: string | null,
): Promise<void> {
  const { videoId, sourceId, eventId, state, previousEventId } = to;
  const now = deps.clock.now();
  await deps.live.state(tx);
  await deps.streams.deleteSource(tx, sourceId);
  await deps.streams.saveCandidate(tx, { videoId, state, eventId: previousEventId, sourceId: null, autoPublished: false }, byOf(actor), now);
  const version = await deps.live.bumpVersion(tx);
  await deps.journal.append(tx, {
    actor,
    action: LIVE_APPROVE_ACTION,
    target: { collection: SOURCES, id: sourceId },
    at: now,
    before: { videoId, eventId, sourceId, state: have.state },
    after: { videoId, state, eventId: previousEventId, sourceId: null },
    revertOf,
  });
  const payload: LiveChangedPayload = { version, eventIds: [eventId], hidden: [{ eventId, sourceId }] };
  await deps.publisher.publish(tx, LIVE_CHANGED_TOPIC, payload);
}

/**
 * Takes one published video off by its id (SPEC-21b): the same one-step undo as the journal's button, for the session
 * and the admin. The candidate goes back to the queue as the owner's, so the autopilot never publishes it again.
 */
export async function undoApproval(deps: SourcesDeps, input: { videoId: string; actor: Actor }): Promise<SourcesResult<CandidateOutcome>> {
  if (input.actor.kind !== 'owner') return no('forbidden');
  if (!CANDIDATE_ID_PATTERN.test(input.videoId)) return no('invalid', 'video-id');
  return deps.live.inTransaction(null, async (tx) => {
    const [c] = await deps.streams.candidates({ videoIds: [input.videoId] }, tx);
    if (!c) return no<CandidateOutcome>('not-found');
    if (!c.sourceId || !c.eventId || (c.state !== 'approved' && c.state !== 'active' && c.state !== 'dead')) return no<CandidateOutcome>('invalid-state');
    await revertApproval(deps, tx, input.actor, c, { videoId: c.videoId, sourceId: c.sourceId, eventId: c.eventId, state: 'proposed', previousEventId: c.eventId }, null);
    return ok({ videoId: c.videoId, state: 'proposed', created: false });
  });
}

/**
 * The revert-handler rows of the stream sources (`live.approve`, `streams.blacklist`, `streams.candidate`): one step,
 * the reverting owner from the revert's transaction. Rows that created something or were themselves a revert read as
 * `changed-since` (nothing to restore).
 */
export function sourcesRevertHandlers(depsOf: () => Promise<SourcesDeps>, actorOf: (tx: Tx) => Actor): RevertHandler[] {
  return [LIVE_APPROVE_ACTION, STREAMS_BLACKLIST_ACTION, STREAMS_CANDIDATE_ACTION].map((key) => ({
    key,
    async current(tx: Tx, entry: StoredJournalEntry) {
      return currentOf(await depsOf(), tx, entry);
    },
    async revert(tx: Tx, entry: StoredJournalEntry) {
      await revertOne(await depsOf(), tx, entry, actorOf(tx));
    },
  }));
}

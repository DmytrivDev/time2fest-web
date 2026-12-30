/**
 * Candidate rules of the stream sources queue (SPEC-21a [А1], [А6] … [А9], AC-8 … AC-11, AC-15, AC-17, AC-23,
 * AC-31, AC-46), ring 1 — pure: time and configuration are parameters, no I/O, no clock.
 */
import type { CandidateReason, CandidateState, FoundBy } from '@time2fest/contracts';
import { FOUND_BY } from '@time2fest/contracts';
import { FACEBOOK_ORDER, PUSH_ONLY_ORDER, RESERVE_ORDER, TV_ORDER, UNKNOWN_ORDER, type LiveConfig } from './config';
import type { LiveEvent } from './moment';

/** Who asks for a state change: the autopilot (`auto`, SPEC-21b: approve only), the owner, the agent, the server (check, blacklist, source status, retention) or a journal revert. */
export type CandidateActor = 'owner' | 'agent' | 'server' | 'auto' | 'revert';

export type TransitionResult = { ok: true } | { ok: false; code: 'invalid-state' };

type Rule = readonly [from: readonly (CandidateState | null)[], to: readonly CandidateState[], actors: readonly CandidateActor[]];

/** The AC-8 table, row by row (the revert row is handled apart: it needs the previous state). */
const TABLE: readonly Rule[] = [
  [[null], ['new', 'proposed', 'rejected'], ['server']],
  [['new'], ['proposed'], ['agent', 'owner', 'server']],
  [['new', 'proposed'], ['approved', 'rejected'], ['owner']],
  [['new', 'proposed'], ['approved'], ['auto']],
  [['new', 'proposed'], ['rejected'], ['server']],
  // SPEC-21b: a better video of a stranger takes the place in the queue of verdicts.
  [['proposed'], ['new'], ['server']],
  [['approved'], ['active', 'dead'], ['server']],
  [['active'], ['dead'], ['server']],
  [['rejected'], ['new'], ['owner']],
  [['approved', 'active', 'dead', 'rejected'], ['archive'], ['server']],
];

/**
 * May `actor` move a candidate from `from` (`null` = not in the queue yet) to `to`? A journal revert may return any
 * state but `archive` to the `previous` one recorded in the journal row; nothing else passes.
 */
export function transition(from: CandidateState | null, to: CandidateState, actor: CandidateActor, previous?: CandidateState | null): TransitionResult {
  if (actor === 'revert') {
    return from !== null && from !== 'archive' && previous != null && to === previous && to !== from ? { ok: true } : { ok: false, code: 'invalid-state' };
  }
  const allowed = TABLE.some(([f, t, a]) => f.includes(from) && t.includes(to) && a.includes(actor));
  return allowed ? { ok: true } : { ok: false, code: 'invalid-state' };
}

/** The `videos.list` fields of the cheap check ([А7]): no titles, thumbnails or statistics. */
export interface CheapCheckVideo {
  channelId?: string | null;
  privacyStatus?: string | null;
  embeddable?: boolean | null;
  liveBroadcastContent?: string | null;
}

export type CheapVerdict = { state: 'new' | 'proposed' } | { state: 'rejected'; reason: Exclude<CandidateReason, 'owner'> };

/**
 * The cheap check verdict (AC-3, AC-11), reasons in this order: not-found, blacklisted, private, not-embeddable,
 * not-live. A fit video is `proposed` when an event is given, else `new`. `video === null` = YouTube did not return it.
 */
export function cheapVerdict(video: CheapCheckVideo | null, blacklisted: ReadonlySet<string>, eventGiven: boolean): CheapVerdict {
  if (!video) return { state: 'rejected', reason: 'not-found' };
  if (video.channelId && blacklisted.has(video.channelId)) return { state: 'rejected', reason: 'blacklisted' };
  if (video.privacyStatus !== 'public') return { state: 'rejected', reason: 'private' };
  if (video.embeddable !== true) return { state: 'rejected', reason: 'not-embeddable' };
  if (video.liveBroadcastContent !== 'upcoming' && video.liveBroadcastContent !== 'live') return { state: 'rejected', reason: 'not-live' };
  return { state: eventGiven ? 'proposed' : 'new' };
}

/**
 * A known videoId added again (AC-9): the new origin joins the existing ones (in `FOUND_BY` order, no duplicates);
 * the state never changes here — a `rejected` candidate stays `rejected`.
 */
export function mergeOrigin<S extends CandidateState>(existing: { foundBy: readonly FoundBy[]; state: S }, foundBy: FoundBy): { foundBy: FoundBy[]; state: S; changed: boolean } {
  const set = new Set<FoundBy>([...existing.foundBy, foundBy]);
  const merged = FOUND_BY.filter((f) => set.has(f));
  return { foundBy: merged, state: existing.state, changed: !existing.foundBy.includes(foundBy) };
}

const AGENT_REACHABLE: ReadonlySet<CandidateState> = new Set<CandidateState>(['new', 'proposed', 'rejected']);

/** The agent never sets a candidate above `proposed` (AC-31). */
export function capForAgent(state: CandidateState): CandidateState {
  return AGENT_REACHABLE.has(state) ? state : 'proposed';
}

/** The agent's proposals of one quota day are within `agent.proposalsPerDay` ([А13]). */
export function agentProposalAllowed(usedToday: number, cfg: LiveConfig): boolean {
  return usedToday < cfg.agent.proposalsPerDay;
}

/**
 * The share of each ceiled class (`candidates`, `playlists`) the agent's proposals may spend in one quota day
 * (S21-03): a steered agent cannot drain the class ceilings the owner's adds and the watch need on the night.
 */
export const AGENT_CLASS_SHARE = 0.25;

/** The agent's ceiling of `cls` units in one quota day. */
export function agentClassCeiling(cls: 'candidates' | 'playlists', cfg: LiveConfig): number {
  return Math.floor(cfg.classCeilings[cls] * AGENT_CLASS_SHARE);
}

export type AgentProposalKind = 'video' | 'channel' | 'facebook';

/** What one agent proposal is expected to cost before it runs: a video is one `videos.list` (`candidates`); a channel
 * is `channels.list` + the first uploads page (`playlists`) and one check batch of that page (`candidates`); a Facebook address costs nothing. */
export function agentProposalNeeds(kind: AgentProposalKind, cfg: LiveConfig): { candidates: number; playlists: number } {
  const u = cfg.unitsPerListCall;
  if (kind === 'facebook') return { candidates: 0, playlists: 0 };
  return kind === 'video' ? { candidates: u, playlists: 0 } : { candidates: u, playlists: 2 * u };
}

/** The agent's use of one quota day so far. */
export interface AgentDayUse {
  proposals: number;
  candidates: number;
  playlists: number;
}

/** May the agent make one more proposal of `kind` today: under the proposal cap and inside both class shares. */
export function agentWithinCeilings(used: AgentDayUse, kind: AgentProposalKind, cfg: LiveConfig): boolean {
  const needs = agentProposalNeeds(kind, cfg);
  return (
    agentProposalAllowed(used.proposals, cfg) &&
    (needs.candidates === 0 || used.candidates + needs.candidates <= agentClassCeiling('candidates', cfg)) &&
    (needs.playlists === 0 || used.playlists + needs.playlists <= agentClassCeiling('playlists', cfg))
  );
}

/**
 * The default event of an approval ([А8], AC-15): among the (not hidden) events of the channel's zones, the one whose
 * moment is nearest to `scheduledStart` within ±`defaultEventToleranceMs`; ties by eventId. `null` = the owner picks.
 */
export function defaultEvent(
  scheduledStart: number | null,
  channelZones: readonly string[],
  events: readonly Pick<LiveEvent, 'eventId' | 'zoneId' | 'moment' | 'hidden'>[],
  cfg: LiveConfig,
  channelEvents: readonly string[] = [],
): string | null {
  // SPEC-21b: a channel that belongs to places is matched to them only, not to the first city of its zone.
  if (channelEvents.length) {
    const own = events.filter((e) => channelEvents.includes(e.eventId));
    if (own.length === 1 && own[0] && !own[0].hidden) return own[0].eventId;
    return defaultEvent(scheduledStart, own.map((e) => e.zoneId), own, cfg);
  }
  if (scheduledStart == null || !Number.isFinite(scheduledStart)) return null;
  const zones = new Set(channelZones);
  let best: { eventId: string; d: number } | null = null;
  for (const e of events) {
    if (e.hidden || !zones.has(e.zoneId)) continue;
    const d = Math.abs(e.moment - scheduledStart);
    if (d > cfg.defaultEventToleranceMs) continue;
    if (!best || d < best.d || (d === best.d && e.eventId < best.eventId)) best = { eventId: e.eventId, d };
  }
  return best?.eventId ?? null;
}

/** The source fields the chain ceiling reads. */
export interface CeilingSource {
  videoId?: string | null;
  dead?: boolean | null;
  hidden?: boolean | null;
  override?: string | null;
  order?: number;
}

/** Active sources of a chain ([А1]): with a videoId, not dead, not hidden (flag or `override: hidden`), without the reserve. */
export function activeSourceCount(sources: readonly CeilingSource[]): number {
  return sources.filter((s) => !!s.videoId && s.dead !== true && s.hidden !== true && s.override !== 'hidden' && !isReserve(s)).length;
}

/** A reserve source (a webcam or a Facebook live, SPEC-21b): it stands behind the chain and never takes a place in it. */
export const isReserve = (s: Pick<CeilingSource, 'order'>): boolean => (s.order ?? 0) >= RESERVE_ORDER;

/** Who shows an approved video: it decides the tier of its source (SPEC-21b). */
export type SourceTier = 'known' | 'push-only' | 'unknown' | 'speech' | 'webcam' | 'facebook';
const TIER_RANGE: Readonly<Record<SourceTier, readonly [from: number, to: number]>> = {
  known: [0, PUSH_ONLY_ORDER],
  'push-only': [PUSH_ONLY_ORDER, UNKNOWN_ORDER],
  unknown: [UNKNOWN_ORDER, TV_ORDER],
  speech: [TV_ORDER, RESERVE_ORDER],
  webcam: [RESERVE_ORDER, FACEBOOK_ORDER],
  facebook: [FACEBOOK_ORDER, Number.MAX_SAFE_INTEGER],
};

/** The order of a new source: last in its tier, so an official celebration found late still goes before a passer-by. */
export function orderIn(tier: SourceTier, sources: readonly Pick<CeilingSource, 'order'>[]): number {
  const [from, to] = TIER_RANGE[tier];
  const peers = sources.map((s) => s.order ?? 0).filter((o) => o >= from && o < to);
  return peers.length ? Math.min(Math.max(...peers) + 1, to - 1) : from;
}

/** The event has a celebration on air or announced: ordinary TV and webcams do not count. */
export const isCelebration = (s: CeilingSource & { kind?: string | null; status?: string | null }): boolean =>
  !!s.videoId && s.dead !== true && s.hidden !== true && s.override !== 'hidden' && s.kind !== 'webcam' && (s.order ?? 0) < TV_ORDER && (s.status === 'live' || s.status === 'expected');

/** Adding one more source would exceed `maxSourcesPerEvent` (AC-23 `chain-full`). */
export function chainFull(sources: readonly CeilingSource[], cfg: LiveConfig): boolean {
  return activeSourceCount(sources) >= cfg.maxSourcesPerEvent;
}

/** The candidate's YouTube fields are fresh enough to be written into the source on approve ([А9], AC-17). */
export function checkIsFresh(ytFetchedAt: number | null | undefined, now: number, cfg: LiveConfig): boolean {
  return ytFetchedAt != null && now - ytFetchedAt <= cfg.candidateFreshMs;
}

/**
 * The candidate follows its approved source (AC-10): `approved` → `active` on the first `live`, `approved`/`active`
 * → `dead` when the source dies. `null` = no change.
 */
export function candidateOnSourceStatus(state: CandidateState, sourceLive: boolean, sourceDead: boolean): CandidateState | null {
  if (sourceDead && (state === 'approved' || state === 'active')) return 'dead';
  if (sourceLive && state === 'approved') return 'active';
  return null;
}

/** A candidate as the retention pass reads it (times as epoch ms). */
export interface RetentionCandidate {
  videoId: string;
  state: CandidateState;
  /** When the YouTube fields were fetched; `null` = none kept. */
  ytFetchedAt: number | null;
  stateChangedAt: number;
}

export interface RetentionPlan {
  /** `videos.list` again: fields older than `candidateRefreshMs` of a live-queue candidate. */
  refresh: string[];
  /** Clear the YouTube fields, keep ours (videoId, channelId, origin, state, reason, decision time). */
  strip: string[];
  /** Move to `archive`. */
  archive: string[];
}

const REFRESHED: ReadonlySet<CandidateState> = new Set<CandidateState>(['new', 'proposed', 'approved', 'active']);
const ARCHIVABLE: ReadonlySet<CandidateState> = new Set<CandidateState>(['approved', 'active', 'dead', 'rejected']);
const STRIPPED: ReadonlySet<CandidateState> = new Set<CandidateState>(['rejected', 'dead', 'archive']);

/** The daily retention plan (AC-46). Each videoId lands in at most one of refresh / strip; archive implies strip. */
export function retentionPlan(candidates: readonly RetentionCandidate[], now: number, cfg: LiveConfig): RetentionPlan {
  const plan: RetentionPlan = { refresh: [], strip: [], archive: [] };
  for (const c of candidates) {
    const archive = ARCHIVABLE.has(c.state) && now - c.stateChangedAt >= cfg.candidateArchiveMs;
    if (archive) plan.archive.push(c.videoId);
    const hasFields = c.ytFetchedAt != null;
    if (hasFields && (archive || STRIPPED.has(c.state))) plan.strip.push(c.videoId);
    else if (hasFields && REFRESHED.has(c.state) && now - (c.ytFetchedAt as number) >= cfg.candidateRefreshMs) plan.refresh.push(c.videoId);
  }
  return plan;
}

/**
 * Stream sources wire vocabulary (SPEC-21a): channels, blacklist, candidate queue, owner slice «Джерела» actions and
 * the stream-search agent's three addresses. Zod-free types and constants; schemas live in `streams.schemas.ts`.
 */

export const CANDIDATE_STATES = ['new', 'proposed', 'approved', 'rejected', 'active', 'dead', 'archive'] as const;
export type CandidateState = (typeof CANDIDATE_STATES)[number];

/** Why a candidate is `rejected`: the cheap check (AC-11), the blacklist (AC-3), the owner or the judge (SPEC-21b). */
export const CANDIDATE_REASONS = ['blacklisted', 'private', 'not-embeddable', 'not-live', 'not-found', 'owner', 'claude'] as const;
export type CandidateReason = (typeof CANDIDATE_REASONS)[number];

/** Where a candidate was found (AC-7); a candidate keeps every origin it was added from (AC-9). */
export const FOUND_BY = ['owner', 'agent', 'playlist', 'search', 'import'] as const;
export type FoundBy = (typeof FOUND_BY)[number];

/**
 * The mode of the stream search (SPEC-21b): `auto` publishes what passes every rule, `review` keeps everything for the
 * owner's yes, `off` searches and publishes nothing (what is already in the chains goes on).
 */
export const STREAMS_MODES = ['auto', 'review', 'off'] as const;
export type StreamsMode = (typeof STREAMS_MODES)[number];

/** `watched` = «стежимо», `proposed` = «запропоновано» (by the agent, not watched until the owner approves), `off`. */
export const CHANNEL_STATES = ['watched', 'proposed', 'off'] as const;
export type ChannelState = (typeof CHANNEL_STATES)[number];

/** Channel types of the expected-streams table; `irl` = streamers (В4). */
export const CHANNEL_KINDS = ['address', 'celebration', 'irl', 'tv', 'webcam'] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];

/** 1 … 3 = watched closely; 4 = followed by push notifications only (SPEC-21b). */
export const CHANNEL_PRIORITIES = [1, 2, 3, 4] as const;
export const PUSH_ONLY_PRIORITY = 4;
export type ChannelPriority = (typeof CHANNEL_PRIORITIES)[number];

/** AC-14: anything else is `invalid` without a YouTube call. */
export const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
export const CHANNEL_ID_PATTERN = /^UC[A-Za-z0-9_-]{22}$/;

export const STREAMS_EVIDENCE_URL_MAX = 500;
export const STREAMS_NOTE_MAX = 300;
export const STREAMS_REASON_MAX = 200;
export const STREAMS_NAME_MAX = 120;
export const STREAMS_CITY_MAX = 80;
/** Every owner and agent body of this wave (AC-21, AC-33). */
export const STREAMS_BODY_MAX_BYTES = 1024;
/** Agent candidate list page size (contract `GET /cms-api/stream-agent/candidates`). */
export const AGENT_CANDIDATES_PAGE_MAX = 100;

/** A raw request body within `STREAMS_BODY_MAX_BYTES` (UTF-8 bytes, not characters). */
export function streamsBodyWithinLimit(raw: string): boolean {
  return new TextEncoder().encode(raw).length <= STREAMS_BODY_MAX_BYTES;
}

// ---- Agent: `GET /cms-api/stream-agent/channels` ----

export interface AgentChannel {
  channelId: string;
  name: string;
  type: ChannelKind;
  zones: string[];
  seasons: string[];
  priority: ChannelPriority;
  state: ChannelState;
}

export interface AgentChannelsResponse {
  channels: AgentChannel[];
  /** Blacklisted channelIds. */
  blacklist: string[];
}

// ---- Agent: `GET /cms-api/stream-agent/candidates?state=&eventId=&cursor=` ----

export interface AgentCandidatesQuery {
  state?: CandidateState;
  eventId?: string;
  cursor?: string;
}

export interface AgentCandidate {
  videoId: string;
  /** Absent while the cheap check has not run yet (AC-13) or the video was not found. */
  channelId?: string;
  foundBy: FoundBy[];
  state: CandidateState;
  eventId?: string;
  reason?: CandidateReason;
  scheduledStartTime?: string;
  checkedAt?: string;
}

export interface AgentCandidatesResponse {
  /** At most `AGENT_CANDIDATES_PAGE_MAX`. */
  items: AgentCandidate[];
  next?: string;
}

// ---- Agent: `POST /cms-api/stream-agent/candidates` ----

interface ProposeExtras {
  eventId?: string;
  /** https only, ≤ `STREAMS_EVIDENCE_URL_MAX`. */
  evidenceUrl?: string;
  /** ≤ `STREAMS_NOTE_MAX`. */
  note?: string;
}

/** A Facebook live (`parseFacebookUrl`): the event and the page that names it are required, the owner decides always. */
export interface AgentProposeFacebook {
  facebookUrl: string;
  eventId: string;
  evidenceUrl: string;
  /** The city, in any of our languages or English. */
  city?: string;
  /** The announced start, UTC ISO; absent = it is on as soon as the owner says yes. */
  startsAt?: string;
  note?: string;
}

export type AgentProposeBody = (({ videoId: string } | { channelId: string }) & ProposeExtras) | AgentProposeFacebook;

export interface AgentProposeResult {
  videoId?: string;
  channelId?: string;
  /** A candidate state for `videoId`, a channel state for `channelId`. */
  state: CandidateState | ChannelState;
  reason?: CandidateReason;
  created: boolean;
  /** For `channelId`: candidates added from the uploads playlist (AC-12). */
  added?: number;
}

// ---- Owner: `/cms-api/streams/*` (slice «Джерела», owner only) ----

export const STREAMS_ACTIONS = [
  'channel-add',
  'channel-edit',
  'blacklist',
  'unblacklist',
  'channel-approve',
  'candidate-add',
  'approve',
  'reject',
  'requeue',
  'mode',
  'undo',
] as const;
export type StreamsAction = (typeof STREAMS_ACTIONS)[number];

interface ChannelFields {
  name: string;
  kind: ChannelKind;
  zones: string[];
  priority: ChannelPriority;
}

export type StreamsActionBody =
  | ({ action: 'channel-add'; channelId: string } & ChannelFields)
  | ({ action: 'channel-edit'; channelId: string } & Partial<ChannelFields> & { state?: 'watched' | 'off' })
  | { action: 'blacklist' | 'unblacklist'; channelId: string; reason: string }
  | { action: 'channel-approve'; channelId: string }
  | ({ action: 'candidate-add'; eventId?: string } & ({ videoId: string } | { channelId: string }))
  | { action: 'candidate-add'; facebookUrl: string; eventId: string }
  | { action: 'approve'; videoId: string; eventId: string; reason?: string }
  | { action: 'reject'; videoId: string; reason: string }
  | { action: 'requeue'; videoId: string }
  | { action: 'mode'; mode: StreamsMode }
  | { action: 'undo'; videoId: string };

/** `GET /cms-api/streams/view` filters (AC-20). */
export interface StreamsViewQuery {
  state?: CandidateState;
  eventId?: string;
}

// ---- `GET /cms-api/streams/view` value (AC-20): the slice «Джерела» reads it (owner only) ----

export interface StreamsViewChannel {
  channelId: string;
  name: string;
  kind: string;
  zones: string[];
  seasons: string[];
  priority: number;
  state: string;
  blacklisted: boolean;
  blacklistReason: string | null;
  blacklistSource: string | null;
  proposedBy: string | null;
  uploadsPlaylistId: string | null;
  uploadsFetchedAt: string | null;
  lastPlaylistAt: string | null;
  lastSearchAt: string | null;
}

export interface StreamsViewCandidate {
  videoId: string;
  channelId: string | null;
  channelName: string | null;
  foundBy: FoundBy[];
  state: CandidateState;
  reason: CandidateReason | null;
  eventId: string | null;
  sourceId: string | null;
  title: string | null;
  /** Published by the autopilot, not by the owner (SPEC-21b). */
  auto: boolean;
  scheduledStartTime: string | null;
  checkedAt: string | null;
  stateChangedAt: string | null;
  evidenceUrl: string | null;
  note: string | null;
  /** The event the approval form preselects ([А8], AC-15); `null` = the owner picks. */
  defaultEventId: string | null;
  /** Approved (or active) while its channel is blacklisted now (AC-4): kept in the chain, shown with a marker. */
  fromBlacklisted: boolean;
}

export interface StreamsViewQuota {
  cls: 'candidates' | 'playlists' | 'search';
  used: number;
  limit: number;
  percent: number;
  /** The next quota-day boundary, UTC ISO. */
  resetAt: string;
}

/**
 * One admin record of role `stream-agent` and whether it holds an active API key. Never the key itself: the key is
 * shown once, in the answer of `POST /cms-api/admins/:id/issue-key`.
 */
export interface StreamsAgentKey {
  adminId: string;
  email: string;
  active: boolean;
  /** When the active key was issued (the journal row `key.issue`), UTC ISO; `null` without a key or row. */
  issuedAt: string | null;
}

export interface StreamsViewValue {
  now: string;
  mode: StreamsMode;
  channels: StreamsViewChannel[];
  candidates: StreamsViewCandidate[];
  /** The cursor of the next page of candidates (same filters), when there is one. */
  next?: string;
  /** The season's events (not hidden), by moment: the approval picks any of them. */
  events: { eventId: string; zoneId: string; moment: string }[];
  quota: StreamsViewQuota[];
  /** The `stream-agent` admins (by id) and their key status; empty = none created yet. */
  agentKeys: StreamsAgentKey[];
}

// ---- Input file `data/stream-channels.json` (`import channels`, AC-39) ----

export interface StreamChannelsFileChannel {
  channelId: string;
  name: string;
  kind: ChannelKind;
  /** Absent = the zones of `eventIds`. */
  zones?: string[];
  /** The events of the channel's own place, its main one first; absent = many places or unknown. */
  eventIds?: string[];
  /** Webcams: the title of the right camera, variants separated by `|`. */
  titleMatch?: string;
  priority: ChannelPriority;
}

export interface StreamChannelsFile {
  version: 1;
  /** `YYYY-YY`, e.g. `2026-27`. */
  season: string;
  channels: StreamChannelsFileChannel[];
  blacklist: { channelId: string; reason: string }[];
}

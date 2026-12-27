/**
 * Ports of the live-air capability (SPEC-12), ring 2. They name the conversation, never a vendor type.
 * `PresenceSource` is the realtime presence read (S9): only each entry's `chan_info`, never a client id.
 */
import type { CandidateReason, CandidateState, ChannelState, FoundBy, StreamCity, StreamStatus, StreamsDecider, StreamsMode } from '@time2fest/contracts';
import type { SourceOverride, ZoneLive, StoredSource } from '../domain/live/chain';
import type { QuotaBucket } from '../domain/live/config';
import type { LiveEvent } from '../domain/live/moment';
import type { ReviewRecord } from '../domain/live/review';
import type { AgentCounterKey, QuotaCounterKey, QuotaState, WideSlotKey } from '../domain/live/quota';
import type { YoutubeVideoState } from '../domain/live/status';
import type { Tx } from '../events/ports';
import type { CentrifugoPresenceApi } from '../realtime/ports';

export type { Tx };

export type VideoStatusError = 'quota-exceeded' | 'unavailable' | 'invalid';

export type VideoStatusResult = { items: YoutubeVideoState[] } | { error: VideoStatusError };

/** One `videos.list` conversation: at most B ids; an id missing from `items` is gone. */
export interface VideoStatusSource {
  list(ids: readonly string[]): Promise<VideoStatusResult>;
}

/** One found video as `search.list` describes it (the snippet costs nothing more). */
export interface SearchItem {
  videoId: string;
  channelId: string;
  title: string;
  channelTitle: string;
}
/** `items` = the snippets of a free search; a search of one channel gives ids only. */
export type SearchResult = { ids: string[]; items?: SearchItem[] } | { error: VideoStatusError };
/** One channel's broadcasts (SPEC-21a), or a phrase over all of YouTube (SPEC-21b). */
export type SearchQuery = { channelId: string; eventType?: 'upcoming' | 'live' } | { q: string; relevanceLanguage?: string; regionCode?: string; eventType: 'live' };

export interface SearchSource {
  /** `eventType` absent = `upcoming`; `live` finds a running stream nobody announced (SPEC-21b). */
  search(query: SearchQuery): Promise<SearchResult>;
}

/** `channels.list` of one batch of channel ids; a channel that is gone or unknown is absent from `channels`. */
export type ChannelsResult = { channels: { id: string; uploadsPlaylistId: string }[] } | { error: VideoStatusError };

/** What tells a real organiser from a copy (SPEC-21b); `null` = the channel hides it. */
export interface ChannelFacts {
  subscribers: number | null;
  /** Epoch ms the channel was made. */
  since: number | null;
  /** ISO code the channel states. */
  country: string | null;
}
export type ChannelFactsResult = { facts: ReadonlyMap<string, ChannelFacts> } | { error: VideoStatusError };

export interface ChannelSource {
  channels(ids: readonly string[]): Promise<ChannelsResult>;
  /** Of unknown channels the judge looks at; absent = the source cannot tell. */
  channelFacts?(ids: readonly string[]): Promise<ChannelFactsResult>;
}

/** `playlistItems.list` first page of an uploads playlist: video ids, newest first. */
export type PlaylistPageResult = { ok: true; videoIds: string[] } | { ok: false; reason: 'not-found' | VideoStatusError };

export interface PlaylistSource {
  firstPage(playlistId: string): Promise<PlaylistPageResult>;
}

/**
 * Quota counters per quota day (AC-31 … AC-35). Every write is one atomic statement, so calls from several
 * instances are each counted once.
 */
export interface QuotaStore {
  /** The counters of one quota day (an absent counter = nothing used yet). */
  read(day: string): Promise<QuotaState>;
  /** Adds `units` (≥1) to the counter and returns its new `used`. */
  charge(day: string, key: QuotaCounterKey | AgentCounterKey | WideSlotKey, units: number): Promise<number>;
  /** The `used` of each of `keys` on `day` (0 for an absent counter), in the order of `keys`. */
  usedOf(day: string, keys: readonly (AgentCounterKey | WideSlotKey)[]): Promise<number[]>;
  /** Stops the bucket until `until`; true only for the call that set (or extended) the stop. */
  markExceeded(day: string, bucket: QuotaBucket, until: number): Promise<boolean>;
  /** Records the day's 80 % alarm; true only for the first call of the day. */
  mark80(day: string, bucket: QuotaBucket, at: number): Promise<boolean>;
}

/** A `stream-sources` row as the live services read it (times as epoch ms). */
export interface LiveSource extends StoredSource {
  /** The owner added or edited it. */
  adminEdited?: boolean;
  nextOffWindowCheckAt?: number | null;
  deadReason?: string | null;
}

/** The YouTube fields of one source as fetched (AC-73: each carries `ytFetchedAt`). */
export type YoutubeFields = Omit<YoutubeVideoState, 'videoId' | 'channelId' | 'title' | 'viewers'>;

/** The result of one check (or of the retention clearing) written onto one source. */
export interface SourceCheck {
  sourceId: string;
  /** Fetched fields with their fetch time; `null` clears every YouTube field and `ytFetchedAt` (AC-73). */
  youtube: { fields: YoutubeFields; fetchedAt: number } | null;
  /** The poller's status; absent while an `override` holds the source (AC-9). */
  verdict?: { status: StreamStatus | null; startsAt?: number | null; dead: boolean; deadReason: string | null };
  /** A successful status check at this time; absent leaves `lastChecked` as it is. */
  lastChecked?: number;
  /** Absent leaves the stored value. */
  nextOffWindowCheckAt?: number | null;
}

/** A queued ad-hoc check (a player report or a replace, AC-43). */
export interface PendingCheck {
  sourceId: string;
  at: number;
}

/** An owner / operator edit of one source (S10, AC-51 … AC-55); an absent field keeps its stored value. */
export interface SourceEdit {
  hidden?: boolean;
  hiddenReason?: string | null;
  order?: number;
  override?: SourceOverride | null;
  videoId?: string;
  status?: string | null;
  dead?: boolean;
  deadReason?: string | null;
  /** Clears every YouTube field and `ytFetchedAt`, `lastChecked` (a new video is unverified until checked). */
  clearYoutube?: boolean;
  adminEditedAt?: number;
}

/** A source added by the owner (replace by videoId, AC-55): unverified. */
export interface NewSource {
  sourceId: string;
  eventId: string;
  /** Absent = `youtube`. */
  platform?: 'youtube' | 'facebook';
  videoId: string;
  order: number;
  status: string;
  adminEditedAt: number;
  /** SPEC-21a [П-5]: the YouTube fields of an approved candidate, written with `ytFetchedAt`. */
  youtube?: { fields: YoutubeFields; fetchedAt: number };
  /** Name and kind of the new source (an approved candidate takes them from its channel). */
  name?: string;
  kind?: string;
  /** A city outside the catalog. */
  city?: StreamCity | null;
}

export interface LiveStateRecord {
  version: number;
  at: number | null;
  lastFannedOut: number;
  zoneLive: ZoneLive;
  pendingChecks: PendingCheck[];
}

export interface LiveStore {
  /** Runs `fn` in one transaction (joining `tx`'s when given); a throw rolls it back. */
  inTransaction<T>(tx: Tx | null, fn: (tx: Tx) => Promise<T>): Promise<T>;
  /** Stored sources, every one or those of the given events / source ids. */
  sources(filter?: { eventIds?: readonly string[]; sourceIds?: readonly string[] }, tx?: Tx): Promise<LiveSource[]>;
  /** The live state; inside `tx` it first takes the live lock (held until `tx` ends). */
  state(tx?: Tx): Promise<LiveStateRecord>;
  /** Writes check results in `tx`. */
  applyChecks(tx: Tx, checks: readonly SourceCheck[]): Promise<void>;
  /** `version + 1` (and `at` = now) under the live lock in `tx`; returns the new version. */
  bumpVersion(tx: Tx): Promise<number>;
  /** Applies one edit to one source in `tx`. */
  editSource(tx: Tx, sourceId: string, edit: SourceEdit): Promise<void>;
  /** Adds one source in `tx`. */
  insertSource(tx: Tx, source: NewSource): Promise<void>;
  /** Writes `live-state.zoneLive` under the live lock in `tx`. */
  setZoneLive(tx: Tx, zoneLive: ZoneLive): Promise<void>;
  /** Queues an ad-hoc check of a source (a source already queued stays queued once); joins `tx` when given. */
  addPendingCheck(check: PendingCheck, tx?: Tx): Promise<void>;
  /** Takes every queued check and empties the queue, atomically (one instance gets each). */
  claimPendingChecks(): Promise<PendingCheck[]>;
}

/** A source of `data/streams.json` as `import chains` writes it (times as epoch ms). */
export interface ImportedSource {
  sourceId: string;
  eventId: string;
  platform: SourcePlatformLike;
  videoId: string | null;
  kind: string;
  name: string;
  order: number;
  /** A city outside the catalog the source films (`placeLimits.ts`); `null` = the event's own. */
  city: StreamCity | null;
  /** Initial poller fields: written on add only, never on change. */
  status: string | null;
  startsAt: number | null;
  embeddable: boolean;
  lastChecked: number | null;
}

type SourcePlatformLike = 'youtube' | 'none';

/** A stored source as `import chains` compares it. */
export interface StoredImportSource extends Omit<ImportedSource, 'status' | 'startsAt' | 'embeddable' | 'lastChecked'> {
  /** Owner-edited (`adminEditedAt`) or `override` set: the import never writes it. */
  protected: boolean;
}

/** The `stream-sources` conversation of `import chains`. */
export interface LiveImportStore {
  read(): Promise<StoredImportSource[]>;
  add(tx: Tx, source: ImportedSource): Promise<void>;
  /** Writes only the static fields (event, platform, video, kind, name, order, city). */
  change(tx: Tx, source: ImportedSource): Promise<void>;
}

/**
 * Claims the fan-out of one live version across instances (AC-5): true for exactly one caller per version, and never
 * for a version ≤ one already claimed (`live-state.lastFannedOut`).
 */
export interface LiveFanOutClaim {
  claim(version: number): Promise<boolean>;
}

/** The events the live air knows:their effective moments and the `hidden` correction (AC-10, AC-58). */
export interface LiveEventSource {
  events(): Promise<LiveEvent[]>;
}

/** The presence of one channel (SPEC-12 AC-61): `unavailable` when the transport cannot answer now. */
export type PresenceSource = CentrifugoPresenceApi;

export type LiveLeaseName = 'live-poller' | 'live-viewers' | 'live-sources' | 'live-review';

/** One holder per lease name across every instance (Postgres lease rows, [П-5]). */
export interface LiveLease {
  /** Takes or renews the lease for `ttlMs`; false while another instance holds it. */
  acquire(name: LiveLeaseName, ttlMs: number): Promise<boolean>;
  release(name: LiveLeaseName): Promise<void>;
}

/** A `stream-candidates` row as the sources services read it (times as epoch ms). */
export interface StoredCandidate {
  /** The YouTube id, or `fb:<number>` of a Facebook live (`isFacebookId`): that one never goes into a YouTube call. */
  videoId: string;
  channelId: string | null;
  foundBy: FoundBy[];
  state: CandidateState;
  reason: CandidateReason | null;
  eventId: string | null;
  sourceId: string | null;
  /** YouTube's title: a YouTube field, cleared with the others (SPEC-21b). */
  title?: string | null;
  liveBroadcastContent: string | null;
  scheduledStartTime: number | null;
  embeddable: boolean | null;
  privacyStatus: string | null;
  ytFetchedAt: number | null;
  checkedAt: number | null;
  stateChangedAt: number | null;
  stateChangedBy: string | null;
  evidenceUrl: string | null;
  note: string | null;
  /** Published by the autopilot (SPEC-21b). */
  autoPublished?: boolean;
  /** The owner was asked about it on the phone; absent = not yet. */
  askedAt?: number | null;
  /** YouTube fields shown with the question, cleared with the title. */
  channelTitle?: string | null;
  startedAt?: number | null;
  /** People watching at the last check: ranks the waiting ones (`domain/live/rank.ts`), cleared with the title. */
  viewers?: number | null;
  /** A city outside the catalog the video is from (`placeLimits.ts`); `null` = the event's own. */
  city?: StreamCity | null;
  /** The judge's verdict, its claim and the phone message (`domain/live/review.ts`). */
  review?: ReviewRecord | null;
}

/** A `stream-channels` row as the sources services read it (times as epoch ms). */
export interface StoredStreamChannel {
  channelId: string;
  uploadsPlaylistId: string | null;
  uploadsFetchedAt: number | null;
  name: string;
  kind: string;
  zones: string[];
  /** The events of the channel's own place (SPEC-21b); empty = it shows many places or the place is unknown. */
  eventIds?: string[];
  /** Webcam channels: the title of the right camera, variants separated by `|`. */
  titleMatch?: string | null;
  seasons: string[];
  priority: number;
  state: ChannelState;
  blacklisted: boolean;
  blacklistReason: string | null;
  blacklistSource: string | null;
  proposedBy: string | null;
  adminEditedAt: number | null;
  lastPlaylistAt: number | null;
  lastSearchAt: number | null;
  /** The last request of the YouTube push subscription; absent = never. */
  pushAskedAt?: number | null;
}

export interface CandidateFilter {
  videoIds?: readonly string[];
  states?: readonly CandidateState[];
  eventId?: string;
  channelId?: string;
  sourceIds?: readonly string[];
  /** Only rows the review has touched. */
  reviewed?: true;
  /** One page, newest decision first (`stateChangedAt` desc, absent last, then videoId); ordered and cut by the store. */
  page?: { offset: number; limit: number };
}

export interface ChannelFilter {
  channelIds?: readonly string[];
  state?: ChannelState;
  blacklisted?: boolean;
  kind?: string;
  /** Leaves out the thousands of push-only channels (SPEC-21b). */
  maxPriority?: number;
}

/**
 * The candidates and channels conversation of the sources services (SPEC-21a). Writes join the caller's `tx`; reads
 * inside `tx` lock the rows they return (`FOR UPDATE`), so a check-then-write in one transaction is safe.
 */
export interface StreamsStore {
  candidates(filter?: CandidateFilter, tx?: Tx): Promise<StoredCandidate[]>;
  channels(filter?: ChannelFilter, tx?: Tx): Promise<StoredStreamChannel[]>;
  /**
   * Inserts or updates one candidate in `tx`: absent fields keep their stored value (or the default on insert);
   * `stateChangedAt/By` are stamped (`at`, `by`) when the state changes or the row is new.
   */
  saveCandidate(tx: Tx, candidate: Partial<StoredCandidate> & Pick<StoredCandidate, 'videoId'>, by: string, at: number): Promise<void>;
  /** Inserts or updates one channel in `tx`; absent fields keep their stored value (or the default on insert). */
  saveChannel(tx: Tx, channel: Partial<StoredStreamChannel> & Pick<StoredStreamChannel, 'channelId'>): Promise<void>;
  /**
   * The next channels to ask a push subscription for: watched, never asked or asked before `before`. Never asked first
   * (the closely watched, then by `zoneRank`, the soonest midnight first), then the longest ago.
   */
  pushDue(query: { before: number; limit: number; zoneRank: Readonly<Record<string, number>> }): Promise<string[]>;
  /** Stores when the subscriptions were asked (its own transaction). */
  markPushAsked(channelIds: readonly string[], at: number): Promise<void>;
  /** The number of channels in state `watched` off the blacklist, without the push-only ones. */
  watchedCount(tx?: Tx): Promise<number>;
  /** Removes one `stream-sources` row in `tx` (the revert of `live.approve`, AC-19). */
  deleteSource(tx: Tx, sourceId: string): Promise<void>;
  /** The mode of the search (SPEC-21b); never set = `review`. */
  mode(tx?: Tx): Promise<StreamsMode>;
  setMode(tx: Tx, mode: StreamsMode): Promise<void>;
  /** Who decides about waiting videos (SPEC-21b); never set = `self`. */
  decider(tx?: Tx): Promise<StreamsDecider>;
  setDecider(tx: Tx, decider: StreamsDecider): Promise<void>;
}

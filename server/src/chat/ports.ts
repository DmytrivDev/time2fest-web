/**
 * Ports of the chat (SPEC-15). Row types mirror the three tables of `spec15_chat` (times = server-clock ms);
 * the store interfaces are filled by the SQL adapters (`store.ts`, `moderationStores.ts`). Ports only: no I/O here.
 */
import type { ChatReactionId, ChatSystemWire } from '@time2fest/contracts';
import type { RightsQuery } from '../rights/ports';

export type ChatKind = 'regular' | 'system';
export type ChatModeration = 'ok' | 'hidden' | 'held';

/** One row of `chat_messages`. There is no IP or fingerprint column (NFR-7). */
export interface ChatMessageRow {
  id: string;
  room: string;
  kind: ChatKind;
  createdAt: number;
  subjectId: string | null;
  authorId: string | null;
  nick: string | null;
  flagCode: string | null;
  badges: string[];
  lang: string | null;
  text: string | null;
  replyTo: { id: string; nick: string; excerpt: string } | null;
  replyToSubject: string | null;
  system: ChatSystemWire | null;
  moderation: ChatModeration;
  deletedAt: number | null;
  authorDeleted: boolean;
  publishedAt: number | null;
  /** SPEC-16: instant the message was held (timers read it); null for rows never held. */
  heldAt?: number | null;
  /** SPEC-16: set once by the single winner of a hold decision. */
  decidedAt?: number | null;
  /** Quiet mode: how much the comment says, percent 0 … 100; null / absent = no score. */
  depth?: number | null;
}

/** A row to insert: the store fills `deletedAt`, `authorDeleted` and `publishedAt` defaults. */
export type NewChatMessage = Omit<ChatMessageRow, 'deletedAt' | 'authorDeleted' | 'publishedAt' | 'heldAt' | 'decidedAt'> & { heldAt?: number | null };

/** One row of `chat_reactions`; the key is (messageId, subjectId, reaction). */
export interface ChatReactionRow {
  messageId: string;
  subjectId: string;
  reaction: ChatReactionId;
  createdAt: number;
}

/** One row of `chat_room_settings`. */
export interface ChatRoomSettingsRow {
  room: string;
  slowSeconds: number;
  updatedAt: number;
}

/** Aggregated counts of one message, and which of them the asking subject has set. */
export type ChatReactionCounts = Partial<Record<ChatReactionId, { count: number; mine: boolean }>>;

export interface MessageStore {
  /** Inserts the row; a repeated id is a no-op and returns the stored row (idempotent system messages). */
  insert(db: RightsQuery, row: NewChatMessage): Promise<{ row: ChatMessageRow; created: boolean }>;
  get(db: RightsQuery, id: string): Promise<ChatMessageRow | null>;
  /** Newest first by (createdAt, id); `before` is an exclusive cursor. Hidden and deleted rows are included. */
  history(db: RightsQuery, room: string, limit: number, before?: { createdAt: number; id: string }): Promise<ChatMessageRow[]>;
  /** Sets `deletedAt` of an own message; false when missing, not the subject's or already deleted. */
  markDeleted(db: RightsQuery, id: string, subjectId: string, at: number): Promise<boolean>;
  /** Sets `published_at` of the rows after their batch settled. */
  markPublished(db: RightsQuery, ids: readonly string[], at: number): Promise<void>;
  /** Marks the subjects' messages as written by a deleted author (subject-data handler). */
  markAuthorDeleted(db: RightsQuery, subjectIds: readonly string[]): Promise<number>;
  /** Removes every message of the subjects; returns the count. */
  eraseSubject(db: RightsQuery, subjectIds: readonly string[]): Promise<number>;
}

export interface ReactionStore {
  /** Idempotent: a repeated key changes nothing; returns whether the row was created. */
  add(db: RightsQuery, row: ChatReactionRow): Promise<boolean>;
  /** Returns whether a row was removed. */
  remove(db: RightsQuery, messageId: string, subjectId: string, reaction: ChatReactionId): Promise<boolean>;
  counts(db: RightsQuery, messageIds: readonly string[], viewerSubjectId?: string): Promise<Map<string, ChatReactionCounts>>;
  eraseSubject(db: RightsQuery, subjectIds: readonly string[]): Promise<number>;
}

export interface RoomSettingsStore {
  get(db: RightsQuery, room: string): Promise<ChatRoomSettingsRow | null>;
  /** Every room's manual slow-mode seconds (SPEC-16 slow-mode ticker; the table holds one row per room at most). */
  all(db: RightsQuery): Promise<Map<string, number>>;
  /** Upserts the slow-mode seconds of the room. */
  setSlow(db: RightsQuery, room: string, seconds: number, at: number): Promise<ChatRoomSettingsRow>;
}

/** The hold decision events that can win a held row (SPEC-16 [П-3]). */
export type HoldOutcome = 'ok' | 'hidden';

/**
 * Held messages: insert is `MessageStore.insert` with `moderation:'held'`; every decision is one conditional UPDATE —
 * the only gate between the runner, the sweeper, the owner and the author (a deleted row is never decided, EC-2).
 */
export interface HoldStore {
  /**
   * `UPDATE … SET moderation=outcome, decided_at=at[, created_at=at on ok] WHERE id=? AND moderation='held' AND
   * decided_at IS NULL AND deleted_at IS NULL RETURNING`; null = lost the race. `unqueued: true` (async verdict and
   * fallback paths): the row must have no owner queue item, so a row in review (AC-9) waits for the owner and is never
   * decided by the 5 s fallback, even when the sweeper raced the queue insert.
   */
  claimDecision(db: RightsQuery, id: string, outcome: HoldOutcome, at: number, opts?: { unqueued?: boolean }): Promise<ChatMessageRow | null>;
  /** Whether the row is still held, undecided and not deleted (the runner's check after a queue insert). */
  stillHeld(db: RightsQuery, id: string): Promise<boolean>;
  /**
   * SPEC-16 [П-7]: owner hide / restore of a message that is not held — one conditional UPDATE `from` → `to` (not
   * deleted). `to:'ok'` never matches a hidden row that was held and never published (that one is `reopenHidden`).
   * A hide blanks the nick and excerpt of every stored quote of the message and drops its cached translations (S16-03,
   * S16-05); a restore rebuilds the quotes from the message.
   */
  setShownModeration(db: RightsQuery, id: string, from: 'ok' | 'hidden', to: 'ok' | 'hidden'): Promise<ChatMessageRow | null>;
  /** SPEC-16 AC-11/AC-32: restore of an auto-hidden review row (held, never published) → ok with `created_at = at`. */
  reopenHidden(db: RightsQuery, id: string, at: number): Promise<ChatMessageRow | null>;
  /** SPEC-16 AC-11: held, undecided rows whose `kind:'held'` queue item entered at or before `firstAtBefore`. */
  reviewDue(db: RightsQuery, firstAtBefore: number, limit: number): Promise<ChatMessageRow[]>;
  /** Held rows of new authors with `held_at <= olderThan` and no decision (sweeper, also after a restart). */
  overdue(db: RightsQuery, olderThan: number, limit: number): Promise<ChatMessageRow[]>;
  /** Rows of the subject with `moderation='ok'`, counted up to `cap` (new-author rule). */
  countOk(db: RightsQuery, subjectId: string, cap: number): Promise<number>;
  /** Held rows: count and oldest `held_at` (metric `chat.held`). */
  stats(db: RightsQuery): Promise<{ count: number; oldestHeldAt: number | null }>;
}

export type ChatQueueKind = 'report' | 'held';
export type ChatQueueState = 'open' | 'auto-hidden' | 'closed';

/** One row of `chat_queue`. */
export interface ChatQueueRow {
  messageId: string;
  room: string;
  kind: ChatQueueKind;
  state: ChatQueueState;
  reporters: number;
  firstAt: number;
  lastAt: number;
  restoredAt: number | null;
}

export interface QueueStore {
  /** Creates the item or, when it exists, refreshes `reporters`/`lastAt` (a closed item reopens only on a new report). */
  upsert(db: RightsQuery, row: ChatQueueRow): Promise<ChatQueueRow>;
  get(db: RightsQuery, messageId: string): Promise<ChatQueueRow | null>;
  /** Order: reporters desc, last_at desc. */
  list(db: RightsQuery, states: readonly ChatQueueState[], limit: number): Promise<ChatQueueRow[]>;
  setState(db: RightsQuery, messageId: string, state: ChatQueueState, restoredAt?: number | null): Promise<boolean>;
  remove(db: RightsQuery, messageId: string): Promise<boolean>;
  eraseMessages(db: RightsQuery, messageIds: readonly string[]): Promise<number>;
  /** Reopens a closed item as a report item (a new report on it). */
  reopen(db: RightsQuery, messageId: string): Promise<boolean>;
  /** Items in the given states (ops metric). */
  countByStates(db: RightsQuery, states: readonly ChatQueueState[]): Promise<number>;
}

/** One row of `chat_reports`; `reporter` becomes `erased:<uuid>` on erase (keeps the distinct count). */
export interface ChatReportRow {
  messageId: string;
  reporter: string;
  room: string;
  createdAt: number;
}

export interface ReportStore {
  /** Serialises the reporter's reports until the end of the transaction. */
  lockReporter(db: RightsQuery, reporter: string): Promise<void>;
  has(db: RightsQuery, messageId: string, reporter: string): Promise<boolean>;
  /** The reporter's reports with `created_at` in `(since, now]`: count and oldest instant. */
  window(db: RightsQuery, reporter: string, since: number, now: number): Promise<{ count: number; oldestAt: number | null }>;
  /** Idempotent per (messageId, reporter); returns whether the row was created. */
  add(db: RightsQuery, row: ChatReportRow): Promise<boolean>;
  /** Distinct reporters of the message with `created_at > after` (default: all). */
  distinctReporters(db: RightsQuery, messageId: string, after?: number): Promise<number>;
  /**
   * [А20] Distinct TRUSTED reporters of the message with `created_at > after`: a signed-in account, or a subject with at
   * least `newAuthorMessages` ok regular messages (not a "new author", [А2]). Only these count toward the night rule.
   */
  trustedReporters(db: RightsQuery, messageId: string, after: number, newAuthorMessages: number): Promise<number>;
  anonymise(db: RightsQuery, subjectIds: readonly string[]): Promise<number>;
}

/** Server-filled translation cache; `text` ≤ 1500 chars. */
export interface TranslationCache {
  get(db: RightsQuery, messageId: string, to: string): Promise<string | null>;
  put(db: RightsQuery, messageId: string, to: string, text: string, at: number): Promise<void>;
  eraseMessages(db: RightsQuery, messageIds: readonly string[]): Promise<number>;
}

/**
 * S16-02: shared (fast store, every node and bundle) guard of one uncached (message, language) translation: a failed
 * attempt is remembered for a while, and at most one AI call runs at a time (a claim with a TTL).
 */
export interface TranslateGuard {
  failed(messageId: string, to: string): Promise<boolean>;
  markFailed(messageId: string, to: string, ttlMs: number): Promise<void>;
  /** True when this caller won the claim (it must `release` it). */
  claim(messageId: string, to: string, ttlMs: number): Promise<boolean>;
  release(messageId: string, to: string): Promise<void>;
}

/** Where the unattended mode comes from (chat never writes it, [П-6]). */
export interface ModePort {
  unattended(): boolean;
}

/** Task state of the AI moderation layer as chat sees it. */
export interface AiStatePort {
  /** True while the moderation task runs on the fallback filter (provider outage, ceiling, breaker). */
  fallback(): boolean;
}

/** Process-local fault switches for tests ([П-11]); never set by a route. */
export interface ChatFaults {
  dbWrite: boolean;
  publish: boolean;
  metFail: boolean;
}

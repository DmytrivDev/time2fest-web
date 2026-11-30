/**
 * Ports of the chat (SPEC-15). Row types mirror the three tables of `spec15_chat` (times = server-clock ms);
 * the store interfaces are filled by the adapters of later phases. Ports only: no I/O here.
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

/** Held messages: insert is `MessageStore.insert` with `moderation:'held'`; every decision is one conditional UPDATE. */
export interface HoldStore {
  /** `UPDATE … SET moderation=outcome, decided_at=at[, created_at=at on ok] WHERE id=? AND moderation='held' AND decided_at IS NULL RETURNING`; null = lost the race. */
  claimDecision(db: RightsQuery, id: string, outcome: HoldOutcome, at: number): Promise<ChatMessageRow | null>;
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
}

/** One row of `chat_reports`; `reporter` becomes `erased:<uuid>` on erase (keeps the distinct count). */
export interface ChatReportRow {
  messageId: string;
  reporter: string;
  room: string;
  createdAt: number;
}

export interface ReportStore {
  /** Idempotent per (messageId, reporter); returns whether the row was created. */
  add(db: RightsQuery, row: ChatReportRow): Promise<boolean>;
  distinctReporters(db: RightsQuery, messageId: string): Promise<number>;
  /** Reports of the reporter since `since` (rate limit). */
  countSince(db: RightsQuery, reporter: string, since: number): Promise<number>;
  anonymise(db: RightsQuery, subjectIds: readonly string[]): Promise<number>;
}

/** Server-filled translation cache; `text` ≤ 600 chars. */
export interface TranslationCache {
  get(db: RightsQuery, messageId: string, to: string): Promise<string | null>;
  put(db: RightsQuery, messageId: string, to: string, text: string, at: number): Promise<void>;
  eraseMessages(db: RightsQuery, messageIds: readonly string[]): Promise<number>;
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

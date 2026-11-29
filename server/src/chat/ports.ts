/**
 * Ports of the chat (SPEC-15). Row types mirror the three tables of `spec15_chat` (times = server-clock ms);
 * the store interfaces are filled by the adapters of later phases. Ports only: no I/O here.
 */
import type { ChatReactionId, ChatSystemWire } from '@time2fest/contracts';
import type { RightsQuery } from '../rights/ports';

export type ChatKind = 'regular' | 'system';
export type ChatModeration = 'ok' | 'hidden';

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
}

/** A row to insert: the store fills `deletedAt`, `authorDeleted` and `publishedAt` defaults. */
export type NewChatMessage = Omit<ChatMessageRow, 'deletedAt' | 'authorDeleted' | 'publishedAt'>;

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
  /** Upserts the slow-mode seconds of the room. */
  setSlow(db: RightsQuery, room: string, seconds: number, at: number): Promise<ChatRoomSettingsRow>;
}

/** Process-local fault switches for tests ([П-11]); never set by a route. */
export interface ChatFaults {
  dbWrite: boolean;
  publish: boolean;
  metFail: boolean;
}

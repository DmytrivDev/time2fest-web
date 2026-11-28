/**
 * SQL stores of the chat (SPEC-15 W11, [П-1]) over the rights pool (`RightsQuery`): messages, reactions, room
 * settings, and the wire view of a stored row. Times are server-clock ms in `bigint` columns (read back as
 * strings by `pg`, converted here). No log line here ever carries a text, a nick or a subject id (NFR-7).
 */
import type { ChatAuthorWire, ChatMessageWire, ChatReactionId, ChatReactionsWire, ChatSystemWire } from '@time2fest/contracts';
import type { RightsQuery } from '../rights/ports';
import type {
  ChatMessageRow,
  ChatModeration,
  ChatReactionCounts,
  ChatReactionRow,
  ChatRoomSettingsRow,
  MessageStore,
  NewChatMessage,
  ReactionStore,
  RoomSettingsStore,
} from './ports';

/** The publish gate of one message (W13): what the update ticker needs to know before an `update`. */
export interface PublishState {
  id: string;
  room: string;
  moderation: ChatModeration;
  publishedAt: number | null;
  deletedAt: number | null;
}

/** The message store plus the reads of the update ticker and of history (additive to the port). */
export interface ChatMessageStore extends MessageStore {
  /** Publish gates of the given ids; missing ids are absent from the map. */
  publishStates(db: RightsQuery, ids: readonly string[]): Promise<Map<string, PublishState>>;
  /**
   * The newest `limit` rows of the room a viewer may see, newest first by (createdAt, id): hidden rows only when
   * they are the viewer's own (`viewerSubjectId`); deleted rows are included (the wire view drops their text).
   */
  visibleHistory(db: RightsQuery, room: string, limit: number, viewerSubjectId: string | null): Promise<ChatMessageRow[]>;
  /** Ids of every message of the subjects (subject-data handler, W32). */
  idsOfSubjects(db: RightsQuery, subjectIds: readonly string[]): Promise<string[]>;
  /** The subject's last regular message time in the room (slow mode), null when none (A15-04). */
  lastSentAt(db: RightsQuery, room: string, subjectId: string): Promise<number | null>;
  /** Marks a system message deleted; its room, or null when unknown, not system or already deleted (A15-04). */
  markSystemDeleted(db: RightsQuery, id: string, at: number): Promise<string | null>;
  /** The newest `limit` system rows of `systemKind` in the room, newest first, deleted ones included (A15-04). */
  systemRows(db: RightsQuery, room: string, systemKind: string, limit: number): Promise<ChatMessageRow[]>;
  /**
   * Visible regular rows of the room in [from, to) with a text and without `badge`, oldest first, at most `limit`
   * (the greetings counter's room-minute, A15-04).
   */
  regularBetween(db: RightsQuery, room: string, from: number, to: number, withoutBadge: string, limit: number): Promise<ChatMessageRow[]>;
}

const COLUMNS =
  'id, room, kind, created_at, subject_id, author_id, nick, flag_code, badges, lang, text, reply_to, reply_to_subject, system, moderation, deleted_at, author_deleted, published_at';

const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v));
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : num(v));
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);

function rowOf(r: Record<string, unknown>): ChatMessageRow {
  return {
    id: String(r.id),
    room: String(r.room),
    kind: r.kind === 'system' ? 'system' : 'regular',
    createdAt: num(r.created_at),
    subjectId: strOrNull(r.subject_id),
    authorId: strOrNull(r.author_id),
    nick: strOrNull(r.nick),
    flagCode: strOrNull(r.flag_code),
    badges: Array.isArray(r.badges) ? (r.badges as unknown[]).map(String) : [],
    lang: strOrNull(r.lang),
    text: strOrNull(r.text),
    replyTo: (r.reply_to ?? null) as ChatMessageRow['replyTo'],
    replyToSubject: strOrNull(r.reply_to_subject),
    system: (r.system ?? null) as ChatSystemWire | null,
    moderation: r.moderation === 'hidden' ? 'hidden' : 'ok',
    deletedAt: numOrNull(r.deleted_at),
    authorDeleted: r.author_deleted === true,
    publishedAt: numOrNull(r.published_at),
  };
}

export function createSqlMessageStore(): ChatMessageStore {
  return {
    async insert(db, row: NewChatMessage) {
      const res = await db.query(
        `INSERT INTO chat_messages (id, room, kind, created_at, subject_id, author_id, nick, flag_code, badges, lang, text, reply_to, reply_to_subject, system, moderation)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::text[], $10, $11, $12::jsonb, $13, $14::jsonb, $15)
         ON CONFLICT (id) DO NOTHING
         RETURNING ${COLUMNS}`,
        [
          row.id,
          row.room,
          row.kind,
          row.createdAt,
          row.subjectId,
          row.authorId,
          row.nick,
          row.flagCode,
          row.badges,
          row.lang,
          row.text,
          row.replyTo === null ? null : JSON.stringify(row.replyTo),
          row.replyToSubject,
          row.system === null ? null : JSON.stringify(row.system),
          row.moderation,
        ],
      );
      const inserted = res.rows[0];
      if (inserted !== undefined) return { row: rowOf(inserted), created: true };
      const existing = await this.get(db, row.id);
      if (existing === null) throw new Error('chat: message insert conflicted but the row is gone');
      return { row: existing, created: false };
    },

    async get(db, id) {
      const res = await db.query(`SELECT ${COLUMNS} FROM chat_messages WHERE id = $1`, [id]);
      const r = res.rows[0];
      return r === undefined ? null : rowOf(r);
    },

    async history(db, room, limit, before) {
      const res =
        before === undefined
          ? await db.query(`SELECT ${COLUMNS} FROM chat_messages WHERE room = $1 ORDER BY created_at DESC, id DESC LIMIT $2`, [room, limit])
          : await db.query(
              `SELECT ${COLUMNS} FROM chat_messages WHERE room = $1 AND (created_at, id) < ($3, $4) ORDER BY created_at DESC, id DESC LIMIT $2`,
              [room, limit, before.createdAt, before.id],
            );
      return res.rows.map(rowOf);
    },

    async visibleHistory(db, room, limit, viewerSubjectId) {
      const res = await db.query(
        `SELECT ${COLUMNS} FROM chat_messages
         WHERE room = $1 AND (moderation = 'ok' OR ($3::text IS NOT NULL AND subject_id = $3::text))
         ORDER BY created_at DESC, id DESC LIMIT $2`,
        [room, limit, viewerSubjectId],
      );
      return res.rows.map(rowOf);
    },

    async markDeleted(db, id, subjectId, at) {
      // One statement (atomic): the message is marked and every stored quote of it loses its nick and excerpt, so the
      // deleted text never rides a reply in history (S15-02). Replies live in the same room and are never older than
      // their target, so the room/created_at index bounds the scan.
      const res = await db.query<{ n: number }>(
        `WITH d AS (
           UPDATE chat_messages SET deleted_at = $3 WHERE id = $1 AND subject_id = $2 AND deleted_at IS NULL
           RETURNING id, room, created_at
         ), q AS (
           UPDATE chat_messages m SET reply_to = m.reply_to || '{"nick":"","excerpt":""}'::jsonb
             FROM d WHERE m.room = d.room AND m.created_at >= d.created_at AND m.reply_to->>'id' = d.id
         )
         SELECT count(*)::int AS n FROM d`,
        [id, subjectId, at],
      );
      return num(res.rows[0]?.n ?? 0) > 0;
    },

    async markPublished(db, ids, at) {
      if (ids.length === 0) return;
      await db.query(`UPDATE chat_messages SET published_at = $2 WHERE id = ANY($1::text[]) AND published_at IS NULL`, [ids, at]);
    },

    async markAuthorDeleted(db, subjectIds) {
      if (subjectIds.length === 0) return 0;
      const res = await db.query(`UPDATE chat_messages SET author_deleted = true WHERE subject_id = ANY($1::text[]) AND author_deleted = false`, [subjectIds]);
      return res.rowCount;
    },

    async eraseSubject(db, subjectIds) {
      if (subjectIds.length === 0) return 0;
      const res = await db.query(`DELETE FROM chat_messages WHERE subject_id = ANY($1::text[])`, [subjectIds]);
      return res.rowCount;
    },

    async publishStates(db, ids) {
      const out = new Map<string, PublishState>();
      if (ids.length === 0) return out;
      const res = await db.query(`SELECT id, room, moderation, published_at, deleted_at FROM chat_messages WHERE id = ANY($1::text[])`, [ids]);
      for (const r of res.rows) {
        out.set(String(r.id), {
          id: String(r.id),
          room: String(r.room),
          moderation: r.moderation === 'hidden' ? 'hidden' : 'ok',
          publishedAt: numOrNull(r.published_at),
          deletedAt: numOrNull(r.deleted_at),
        });
      }
      return out;
    },

    async idsOfSubjects(db, subjectIds) {
      if (subjectIds.length === 0) return [];
      const res = await db.query(`SELECT id FROM chat_messages WHERE subject_id = ANY($1::text[])`, [subjectIds]);
      return res.rows.map((r) => String(r.id));
    },

    async lastSentAt(db, room, subjectId) {
      const res = await db.query<{ at: string | number | null }>(
        `SELECT max(created_at) AS at FROM chat_messages WHERE room = $1 AND subject_id = $2 AND kind = 'regular'`,
        [room, subjectId],
      );
      return numOrNull(res.rows[0]?.at);
    },

    async markSystemDeleted(db, id, at) {
      const res = await db.query<{ room: string }>(
        `UPDATE chat_messages SET deleted_at = $2 WHERE id = $1 AND kind = 'system' AND deleted_at IS NULL RETURNING room`,
        [id, at],
      );
      return res.rows[0]?.room ?? null;
    },

    async systemRows(db, room, systemKind, limit) {
      const res = await db.query(
        `SELECT ${COLUMNS} FROM chat_messages WHERE room = $1 AND kind = 'system' AND system->>'kind' = $2
          ORDER BY created_at DESC, id DESC LIMIT $3`,
        [room, systemKind, limit],
      );
      return res.rows.map(rowOf);
    },

    async regularBetween(db, room, from, to, withoutBadge, limit) {
      const res = await db.query(
        `SELECT ${COLUMNS} FROM chat_messages
          WHERE room = $1 AND kind = 'regular' AND moderation = 'ok' AND created_at >= $2 AND created_at < $3
            AND NOT ($4 = ANY(badges)) AND text IS NOT NULL
          ORDER BY created_at, id LIMIT $5`,
        [room, from, to, withoutBadge, limit],
      );
      return res.rows.map(rowOf);
    },
  };
}

export function createSqlReactionStore(): ReactionStore {
  return {
    async add(db, row: ChatReactionRow) {
      const res = await db.query(
        `INSERT INTO chat_reactions (message_id, subject_id, reaction, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [row.messageId, row.subjectId, row.reaction, row.createdAt],
      );
      return res.rowCount > 0;
    },

    async remove(db, messageId, subjectId, reaction) {
      const res = await db.query(`DELETE FROM chat_reactions WHERE message_id = $1 AND subject_id = $2 AND reaction = $3`, [messageId, subjectId, reaction]);
      return res.rowCount > 0;
    },

    async counts(db, messageIds, viewerSubjectId) {
      const out = new Map<string, ChatReactionCounts>();
      if (messageIds.length === 0) return out;
      const res = await db.query(
        `SELECT message_id, reaction, count(*)::int AS n, bool_or($2::text IS NOT NULL AND subject_id = $2::text) AS mine
         FROM chat_reactions WHERE message_id = ANY($1::text[]) GROUP BY message_id, reaction`,
        [messageIds, viewerSubjectId ?? null],
      );
      for (const r of res.rows) {
        const id = String(r.message_id);
        const counts = out.get(id) ?? {};
        counts[String(r.reaction) as ChatReactionId] = { count: num(r.n), mine: r.mine === true };
        out.set(id, counts);
      }
      return out;
    },

    async eraseSubject(db, subjectIds) {
      if (subjectIds.length === 0) return 0;
      const res = await db.query(`DELETE FROM chat_reactions WHERE subject_id = ANY($1::text[])`, [subjectIds]);
      return res.rowCount;
    },
  };
}

export function createSqlRoomSettingsStore(): RoomSettingsStore {
  const of = (r: Record<string, unknown>): ChatRoomSettingsRow => ({ room: String(r.room), slowSeconds: num(r.slow_seconds), updatedAt: num(r.updated_at) });
  return {
    async get(db, room) {
      const res = await db.query(`SELECT room, slow_seconds, updated_at FROM chat_room_settings WHERE room = $1`, [room]);
      const r = res.rows[0];
      return r === undefined ? null : of(r);
    },
    async setSlow(db, room, seconds, at) {
      const res = await db.query(
        `INSERT INTO chat_room_settings (room, slow_seconds, updated_at) VALUES ($1, $2, $3)
         ON CONFLICT (room) DO UPDATE SET slow_seconds = EXCLUDED.slow_seconds, updated_at = EXCLUDED.updated_at
         RETURNING room, slow_seconds, updated_at`,
        [room, seconds, at],
      );
      return of(res.rows[0]!);
    },
  };
}

/** The placeholder id / nick / flag of an erased author on the wire (no real value is kept). */
export const DELETED_AUTHOR = 'deleted';

/** Counts for a broadcast: no `mine` (per-viewer fields never ride a channel event, AC-18). */
export function broadcastReactions(counts: ChatReactionCounts | undefined): ChatReactionsWire {
  const out: ChatReactionsWire = {};
  if (counts === undefined) return out;
  for (const [id, c] of Object.entries(counts) as [ChatReactionId, { count: number; mine: boolean }][]) {
    if (c.count > 0) out[id] = { count: c.count };
  }
  return out;
}

/**
 * The wire view of a stored row. Without `viewerSubjectId` it is the broadcast view (no `isMine`, no `mine`);
 * with it, the viewer's fields are added (history with a session, [П-6]). A deleted row keeps only its frame:
 * `deleted: true`, no text and no reply excerpt (AC-17).
 */
export function messageWireOf(row: ChatMessageRow, counts?: ChatReactionCounts, viewerSubjectId?: string | null): ChatMessageWire {
  const viewer = viewerSubjectId ?? null;
  const out: ChatMessageWire = { id: row.id, room: row.room, kind: row.kind, createdAt: row.createdAt, moderation: row.moderation };
  if (row.authorId !== null && row.nick !== null) {
    const author: ChatAuthorWire = {
      id: row.authorId,
      nick: row.nick,
      flagCode: row.flagCode ?? '',
      badges: row.badges.filter((b): b is 'pass' | 'vip' => b === 'pass' || b === 'vip'),
    };
    if (viewer !== null) author.isMine = row.subjectId === viewer;
    if (row.authorDeleted) author.deleted = true;
    out.author = author;
  } else if (row.authorDeleted) {
    // An erased author (W32, AC-39): no id, nick, flag or badges are kept; the wire schema needs non-empty
    // strings, so the frame carries neutral placeholders and `deleted: true` (the site shows «видалений»).
    out.author = { id: DELETED_AUTHOR, nick: DELETED_AUTHOR, flagCode: DELETED_AUTHOR, badges: [], deleted: true };
    if (viewer !== null) out.author.isMine = false;
  }
  if (row.system !== null) out.system = row.system;
  if (row.lang !== null) out.lang = row.lang;
  if (row.deletedAt !== null) {
    out.deleted = true;
    return out;
  }
  if (row.text !== null) out.text = row.text;
  if (row.replyTo !== null) out.replyTo = row.replyTo;
  if (counts !== undefined) {
    if (viewer === null) out.reactions = broadcastReactions(counts);
    else {
      const reactions: ChatReactionsWire = {};
      for (const [id, c] of Object.entries(counts) as [ChatReactionId, { count: number; mine: boolean }][]) {
        if (c.count > 0) reactions[id] = { count: c.count, mine: c.mine };
      }
      out.reactions = reactions;
    }
  }
  return out;
}

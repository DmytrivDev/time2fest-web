/**
 * Subject data of the chat (SPEC-15 W32, FR-PLAT-13; AC-39, [А17]): the row `chat` of `registries/subjectData.ts`.
 * Like the `stamps` row, the handler holds no deps: `createChatSubjectData(ports)` takes a getter that the registry
 * wires to the auth scope (`requireSubjectDataDeps` → `chatOf`), so callers run the registry through
 * `runSubjectDataInScope`.
 * - export: the subject's messages (text kept as stored, deleted ones flagged) and reactions, plus the public author
 *   ids its messages carry; all lists empty → nothing held.
 * - erase (= anonymise): one transaction — the subject's reactions are deleted; its messages keep their text but the
 *   author becomes «видалений» (`author_deleted = true`; `subject_id`, `author_id`, `nick`, `flag_code`, `badges`
 *   cleared); quotes of those messages lose the nick; `reply_to_subject` pointing at the subject is cleared. After the
 *   commit the messages that lost a reaction are marked dirty, so the update ticker publishes the lower counts.
 * SPEC-16 (AC-52, AC-53, EC-16): export also lists the subject's reports (`room`, `messageId`, `createdAt` only — never
 * another reporter) and its held messages (in `messages` with `moderation: 'held'`). Erase/anonymise, in the same
 * transaction: the subject's reports get `reporter = 'erased:<uuid>'` (the distinct count of each queue item stays,
 * `chat_queue` is not touched), undecided held messages are decided as hidden and leave the queue (S16-07), then
 * anonymised like the others, and the translation cache rows of all the
 * subject's messages are deleted.
 * After the commit the subject's chat keys and `chat-send` idempotency results are deleted from the fast store (S15-06).
 * SPEC-20 ([А1], AC-21, S15-08): the text (and language) of the subject's DELETED messages is cleared by the erase —
 * nobody sees them, so nothing justifies keeping them; a deleted message of a live subject keeps its text until the
 * retention purge (for report review). `chat.reply` events lose the subject id through the `events` row (S15-09).
 * Retention «30 днів після свята»: the purge is the `chat` step of `privacy/retention.ts` (FR-PRIV-06).
 * Centrifugo's channel history (≤ 300 s) may still hold the old author for that long (EC-18, accepted).
 */
import type { SubjectDataHandler } from '../platform/subjectData';
import type { RightsDb, RightsQuery } from '../rights/ports';
import { createSqlReportStore, createSqlTranslationCache } from './moderationStores';

export const CHAT_CAPABILITY = 'chat';
export const CHAT_RETENTION = '30 днів після свята';

export interface ChatSubjectExport {
  messages: {
    id: string;
    room: string;
    createdAt: number;
    text: string | null;
    moderation: string;
    deleted: boolean;
    replyToId: string | null;
  }[];
  reactions: { messageId: string; reaction: string; createdAt: number }[];
  /** The subject's reports (SPEC-16 AC-52): what it reported and when; no other reporter. */
  reports: { room: string; messageId: string; createdAt: number }[];
  /** Public author ids carried by the subject's messages (normally one). */
  authorIds: string[];
}

export interface ChatSubjectErase {
  messages: number;
  reactions: number;
  /** Reports unlinked from the subject (SPEC-16 AC-53). */
  reports: number;
  /** Cached translations of the subject's messages deleted (SPEC-16 AC-53). */
  translations: number;
}

export interface ChatSubjectDataPorts {
  db: RightsDb;
  /** Marks a message dirty for the update ticker (counts changed). */
  markDirty(room: string, messageId: string): void;
  /**
   * Deletes the subject's fast-store keys after the commit (S15-06): the `chat:int|rooms|react:<subject>` limit keys
   * and the `chat-send` idempotency results (`idem:chat-send:<len>:<subject>:*`, they hold the message wire).
   * Best effort: a failure is logged by the caller's wiring, never undoes the erase. Absent → nothing to forget.
   */
  forgetFast?(subjectId: string): Promise<void>;
}

/** The registry row: a handler plus its declarative retention (read by people, not by the runner). */
export type ChatSubjectDataRow = SubjectDataHandler & { retention: string; description: string };

const num = (v: unknown): number => Number(v);
const reportStore = createSqlReportStore();
const translationCache = createSqlTranslationCache();

async function exportOf(db: RightsQuery, subjectId: string): Promise<ChatSubjectExport> {
  const [messages, reactions, reports] = await Promise.all([
    db.query<{
      id: string;
      room: string;
      created_at: string;
      text: string | null;
      moderation: string;
      deleted_at: string | null;
      reply_to: { id?: string } | null;
      author_id: string | null;
    }>(
      'SELECT id, room, created_at, text, moderation, deleted_at, reply_to, author_id FROM chat_messages WHERE subject_id = $1 ORDER BY created_at, id',
      [subjectId],
    ),
    db.query<{ message_id: string; reaction: string; created_at: string }>(
      'SELECT message_id, reaction, created_at FROM chat_reactions WHERE subject_id = $1 ORDER BY created_at, message_id, reaction',
      [subjectId],
    ),
    db.query<{ room: string; message_id: string; created_at: string }>(
      'SELECT room, message_id, created_at FROM chat_reports WHERE reporter = $1 ORDER BY created_at, message_id',
      [subjectId],
    ),
  ]);
  const authorIds = [
    ...new Set(
      messages.rows.map((r) => r.author_id).filter((a): a is string => typeof a === 'string'),
    ),
  ];
  return {
    messages: messages.rows.map((r) => ({
      id: r.id,
      room: r.room,
      createdAt: num(r.created_at),
      text: r.text,
      moderation: r.moderation,
      deleted: r.deleted_at !== null,
      replyToId: typeof r.reply_to?.id === 'string' ? r.reply_to.id : null,
    })),
    reactions: reactions.rows.map((r) => ({
      messageId: r.message_id,
      reaction: r.reaction,
      createdAt: num(r.created_at),
    })),
    reports: reports.rows.map((r) => ({ room: r.room, messageId: r.message_id, createdAt: num(r.created_at) })),
    authorIds,
  };
}

async function eraseOf(ports: ChatSubjectDataPorts, subjectId: string): Promise<ChatSubjectErase> {
  const { result, dirty } = await ports.db.tx(async (q) => {
    const gone = await q.query<{ message_id: string; room: string | null; n: number }>(
      `WITH gone AS (DELETE FROM chat_reactions WHERE subject_id = $1 RETURNING message_id)
       SELECT g.message_id, m.room, count(*)::int AS n FROM gone g LEFT JOIN chat_messages m ON m.id = g.message_id GROUP BY g.message_id, m.room`,
      [subjectId],
    );
    // S16-07: an undecided held message of the erased subject is decided as hidden (and leaves the owner queue)
    // before it loses its author, so no verdict, fallback or owner action can publish its text after the erase.
    await q.query(
      `WITH h AS (
         UPDATE chat_messages SET moderation = 'hidden', decided_at = (extract(epoch FROM clock_timestamp()) * 1000)::bigint
          WHERE subject_id = $1 AND moderation = 'held' AND decided_at IS NULL
          RETURNING id
       )
       DELETE FROM chat_queue WHERE message_id IN (SELECT id FROM h)`,
      [subjectId],
    );
    const own = await q.query<{ id: string; deleted: boolean }>(
      `UPDATE chat_messages
          SET author_deleted = true, subject_id = NULL, author_id = NULL, nick = NULL, flag_code = NULL, badges = '{}'::text[],
              text = CASE WHEN deleted_at IS NOT NULL THEN NULL ELSE text END,
              lang = CASE WHEN deleted_at IS NOT NULL THEN NULL ELSE lang END
        WHERE subject_id = $1
        RETURNING id, deleted_at IS NOT NULL AS deleted`,
      [subjectId],
    );
    const ownIds = own.rows.map((r) => r.id);
    const deletedIds = own.rows.filter((r) => r.deleted === true).map((r) => r.id);
    if (ownIds.length > 0) {
      // Quotes lose the nick; quotes of the subject's DELETED messages also lose the excerpt (S15-02), so a deleted
      // text never survives in a reply (the text of a kept message stays readable in the message itself, AC-39).
      await q.query(
        `UPDATE chat_messages
            SET reply_to = CASE WHEN reply_to->>'id' = ANY($2::text[]) THEN reply_to || '{"nick":"","excerpt":""}'::jsonb
                                ELSE jsonb_set(reply_to, '{nick}', '""'::jsonb) END
          WHERE reply_to->>'id' = ANY($1::text[])`,
        [ownIds, deletedIds],
      );
    }
    await q.query('UPDATE chat_messages SET reply_to_subject = NULL WHERE reply_to_subject = $1', [
      subjectId,
    ]);
    const reports = await reportStore.anonymise(q, [subjectId]);
    const translations = await translationCache.eraseMessages(q, ownIds);
    return {
      result: {
        messages: ownIds.length,
        reactions: gone.rows.reduce((s, r) => s + num(r.n), 0),
        reports,
        translations,
      },
      dirty: gone.rows
        .filter((r) => r.room !== null)
        .map((r) => ({ room: r.room as string, id: r.message_id })),
    };
  });
  for (const d of dirty) ports.markDirty(d.room, d.id);
  await ports.forgetFast?.(subjectId);
  return result;
}

/** The registry row `chat` over `ports` (resolved per call: the caller reads them from its scope). */
export function createChatSubjectData(
  ports: () => Promise<ChatSubjectDataPorts>,
): ChatSubjectDataRow {
  return {
    capability: CHAT_CAPABILITY,
    retention: CHAT_RETENTION,
    description:
      'Chat messages (held ones included), reactions and reports of a subject (`chat_messages`, `chat_reactions`, `chat_reports`; `chat_translations` of its messages): export lists messages, reactions and its reports; erase/anonymise turns the author into «видалений», removes the reactions, unlinks the reports (`erased:<uuid>`, queue counts stay) and deletes the cached translations in one transaction. Kept 30 days after sending or 30 days after the holiday (`privacy-retention`, SPEC-20); deleted messages of an erased subject lose their text at once.',
    export: async (id) => exportOf((await ports()).db, id),
    erase: async (id) => eraseOf(await ports(), id),
    anonymise: async (id) => eraseOf(await ports(), id),
  };
}

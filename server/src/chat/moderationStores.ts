/**
 * Adapters of the SPEC-16 chat moderation ports (A16-01): the `chat_reports` and `chat_translations` SQL stores over
 * the rights pool, and the fast-store translation guard (S16-02). The services (`reports.ts`, `translate.ts`) only see
 * the ports of `ports.ts`. No log line here; keys hold message ids, never a text, a nick or a subject in a log.
 */
import type { FastStore } from '../ports';
import type { RightsQuery } from '../rights/ports';
import type { ReportStore, TranslateGuard, TranslationCache } from './ports';

const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v));

/** `chat_reports` (P3 migration); `reporter` becomes `erased:<uuid>` on erase so the distinct count stays (AC-53). */
export function createSqlReportStore(): ReportStore {
  return {
    async lockReporter(db, reporter) {
      await db.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`chat-report:${reporter}`]);
    },
    async has(db, messageId, reporter) {
      const res = await db.query(`SELECT 1 FROM chat_reports WHERE message_id = $1 AND reporter = $2`, [messageId, reporter]);
      return res.rows.length > 0;
    },
    async window(db, reporter, since, now) {
      const res = await db.query(`SELECT count(*)::int AS n, min(created_at) AS oldest FROM chat_reports WHERE reporter = $1 AND created_at > $2 AND created_at <= $3`, [reporter, since, now]);
      const r = res.rows[0];
      return { count: num(r?.n ?? 0), oldestAt: r?.oldest === null || r?.oldest === undefined ? null : num(r.oldest) };
    },
    async add(db, row) {
      const res = await db.query(`INSERT INTO chat_reports (message_id, reporter, room, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [
        row.messageId,
        row.reporter,
        row.room,
        row.createdAt,
      ]);
      return res.rowCount > 0;
    },
    async distinctReporters(db: RightsQuery, messageId: string, after = -1) {
      const res = await db.query(`SELECT count(*)::int AS n FROM chat_reports WHERE message_id = $1 AND created_at > $2`, [messageId, after]);
      return num(res.rows[0]?.n ?? 0);
    },
    async trustedReporters(db, messageId, after, newAuthorMessages) {
      // [А20]: an account (`users.is_anonymous` is not true) or a subject with ≥ newAuthorMessages ok regular messages
      // ([А2], the same count as `HoldStore.countOk`). Erased reporters (`erased:<uuid>`) match neither.
      const res = await db.query(
        `SELECT count(*)::int AS n FROM chat_reports r
          WHERE r.message_id = $1 AND r.created_at > $2
            AND (EXISTS (SELECT 1 FROM users u WHERE u.id::text = r.reporter AND u.is_anonymous IS NOT TRUE)
                 OR (SELECT count(*) FROM (SELECT 1 FROM chat_messages m
                       WHERE m.subject_id = r.reporter AND m.moderation = 'ok' AND m.kind = 'regular' LIMIT $3) t) >= $3)`,
        [messageId, after, newAuthorMessages],
      );
      return num(res.rows[0]?.n ?? 0);
    },
    async anonymise(db, subjectIds) {
      if (subjectIds.length === 0) return 0;
      const res = await db.query(`UPDATE chat_reports SET reporter = 'erased:' || gen_random_uuid()::text WHERE reporter = ANY($1::text[])`, [subjectIds]);
      return res.rowCount;
    },
  };
}

/** `chat_translations` (P3 migration); the first stored translation of (message, language) wins. */
export function createSqlTranslationCache(): TranslationCache {
  return {
    async get(db: RightsQuery, messageId, to) {
      const res = await db.query(`SELECT text FROM chat_translations WHERE message_id = $1 AND to_lang = $2`, [messageId, to]);
      const text = res.rows[0]?.text;
      return typeof text === 'string' ? text : null;
    },
    async put(db, messageId, to, text, at) {
      await db.query(`INSERT INTO chat_translations (message_id, to_lang, text, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [messageId, to, text, at]);
    },
    async eraseMessages(db, messageIds) {
      if (messageIds.length === 0) return 0;
      const res = await db.query(`DELETE FROM chat_translations WHERE message_id = ANY($1::text[])`, [messageIds]);
      return res.rowCount;
    },
  };
}

const failKey = (id: string, to: string) => `chat:tr:fail:${to}:${id}`;
const claimKey = (id: string, to: string) => `chat:tr:claim:${to}:${id}`;

/**
 * S16-02 guard over the fast store (Redis: every node; memory fallback when it is down — `deps.memory` is one per
 * process, so still shared by every bundle copy). A store failure never blocks a translation: `failed` reads as false
 * and `claim` as won (the AI ceiling stays the backstop).
 */
export function createFastTranslateGuard(deps: { fast(): FastStore | undefined; memory: FastStore }): TranslateGuard {
  async function withFallback<T>(op: (s: FastStore) => Promise<T>): Promise<T> {
    const fast = deps.fast();
    if (fast !== undefined) {
      try {
        return await op(fast);
      } catch {
        // fall through to the process memory store
      }
    }
    return op(deps.memory);
  }
  return {
    async failed(id, to) {
      return (await withFallback((s) => s.get(failKey(id, to))).catch(() => null)) !== null;
    },
    async markFailed(id, to, ttlMs) {
      await withFallback((s) => s.set(failKey(id, to), '1', ttlMs)).catch(() => undefined);
    },
    async claim(id, to, ttlMs) {
      return withFallback((s) => s.setIfAbsent(claimKey(id, to), '1', ttlMs)).catch(() => true);
    },
    async release(id, to) {
      await withFallback((s) => s.del(claimKey(id, to))).catch(() => undefined);
    },
  };
}

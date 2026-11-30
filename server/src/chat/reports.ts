/**
 * Chat reports (SPEC-16 [П-8]; AC-26…AC-30, EC-6, EC-7, NFR-6), application ring.
 * - Target first (`reportTarget`): an invalid target → `not_found`; an own message → ok without a record ([А9]).
 * - Then, in one transaction under a per-reporter advisory lock (so parallel reports of one subject never pass the
 *   limit together): a repeat of the same (message, reporter) → ok, nothing stored, the rate untouched (AC-27); the
 *   sliding window of `reportLimit` per `reportWindowMinutes` (AC-28, values from the chat moderation settings); the
 *   row; the queue item upserted with the distinct reporter count (AC-26). A closed item reopens on a new report.
 * - After the commit, the night rule (AC-30): while `mode.unattended()`, distinct reporters after the item's
 *   `restored_at` (all, if never restored) reaching `nightReportHide` hide the message through the owner queue
 *   (`hideShown(id, 'auto-hidden')`: room `update hidden`, item `auto-hidden`).
 * The owner never sees reporter ids (the queue keeps only the count). Log lines carry event names only (NFR-6).
 * No module-level state: rate and counts live in Postgres, so routes in any bundle copy agree.
 */
import type { ApiError } from '@time2fest/contracts';
import type { ChatModerationSettings } from '../domain/chat/moderationSettings';
import { nightCountBase, nightHide, reportRate, reportTarget, reportWindowSince } from '../domain/chat/reports';
import type { RightsDb, RightsQuery } from '../rights/ports';
import type { ChatReportRow, MessageStore, ModePort, QueueStore, ReportStore } from './ports';
import type { ChatQueue } from './queue';

/** `ReportStore` plus what the transactional report path needs. */
export interface ChatReportStore extends ReportStore {
  /** Serialises the reporter's reports until the end of the transaction. */
  lockReporter(db: RightsQuery, reporter: string): Promise<void>;
  has(db: RightsQuery, messageId: string, reporter: string): Promise<boolean>;
  /** The reporter's reports with `created_at` in `(since, now]`: count and oldest instant. */
  window(db: RightsQuery, reporter: string, since: number, now: number): Promise<{ count: number; oldestAt: number | null }>;
  /** Distinct reporters of the message with `created_at > after` (default: all). */
  distinctReporters(db: RightsQuery, messageId: string, after?: number): Promise<number>;
  /** Reopens a closed queue item as a report item. */
  reopen(db: RightsQuery, messageId: string): Promise<boolean>;
}

export interface ChatReportsDeps {
  db(): Promise<RightsDb>;
  messages: Pick<MessageStore, 'get'>;
  queue: Pick<QueueStore, 'upsert'>;
  reports: ChatReportStore;
  ownerQueue: Pick<ChatQueue, 'hideShown'>;
  mode: ModePort;
  settings: { read(): Promise<Pick<ChatModerationSettings, 'reportLimit' | 'reportWindowMinutes' | 'nightReportHide'>> };
  clock: { now(): number };
  log: { warn(fields: Record<string, unknown>): void };
}

export interface ChatReportInput {
  subject: string;
  room: string;
  messageId: string;
}

export type ChatReportResult = { ok: true; value: null } | { ok: false; error: ApiError };

export interface ChatReports {
  report(input: ChatReportInput): Promise<ChatReportResult>;
}

type Outcome = { kind: 'repeat' } | { kind: 'limited'; retryAfterMs: number } | { kind: 'added'; sinceBase: number };

const OK: ChatReportResult = { ok: true, value: null };

export function createChatReports(deps: ChatReportsDeps): ChatReports {
  return {
    async report({ subject, room, messageId }) {
      const db = await deps.db();
      const msg = await deps.messages.get(db, messageId);
      const target = reportTarget(msg === null ? null : { ...msg, deleted: msg.deletedAt !== null }, room, subject);
      if (target === 'not-found') return { ok: false, error: { code: 'not_found' } };
      if (target === 'own') return OK;

      const settings = await deps.settings.read();
      const now = deps.clock.now();
      const outcome = await db.tx(async (q): Promise<Outcome> => {
        await deps.reports.lockReporter(q, subject);
        if (await deps.reports.has(q, messageId, subject)) return { kind: 'repeat' };
        const w = await deps.reports.window(q, subject, reportWindowSince(now, settings.reportWindowMinutes), now);
        const rate = reportRate(w.count, w.oldestAt, now, settings.reportLimit, settings.reportWindowMinutes);
        if (!rate.ok) return { kind: 'limited', retryAfterMs: rate.retryAfterMs };
        const row: ChatReportRow = { messageId, reporter: subject, room, createdAt: now };
        if (!(await deps.reports.add(q, row))) return { kind: 'repeat' };
        const reporters = await deps.reports.distinctReporters(q, messageId);
        const item = await deps.queue.upsert(q, { messageId, room, kind: 'report', state: 'open', reporters, firstAt: now, lastAt: now, restoredAt: null });
        if (item.state === 'closed') await deps.reports.reopen(q, messageId);
        return { kind: 'added', sinceBase: await deps.reports.distinctReporters(q, messageId, nightCountBase(item.restoredAt)) };
      });

      if (outcome.kind === 'limited') return { ok: false, error: { code: 'rate_limited', retryAfterMs: outcome.retryAfterMs } };
      if (outcome.kind === 'added' && nightHide(deps.mode.unattended(), outcome.sinceBase, settings.nightReportHide)) {
        await deps.ownerQueue.hideShown(messageId, 'auto-hidden').catch(() => deps.log.warn({ event: 'chat-report-hide-failed' }));
      }
      return OK;
    },
  };
}

const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v));

/** `chat_reports` (P3 migration); `reporter` becomes `erased:<uuid>` on erase so the distinct count stays (AC-53). */
export function createSqlReportStore(): ChatReportStore {
  async function distinctReporters(db: RightsQuery, messageId: string, after = -1): Promise<number> {
    const res = await db.query(`SELECT count(*)::int AS n FROM chat_reports WHERE message_id = $1 AND created_at > $2`, [messageId, after]);
    return num(res.rows[0]?.n ?? 0);
  }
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
    distinctReporters,
    async countSince(db, reporter, since) {
      const res = await db.query(`SELECT count(*)::int AS n FROM chat_reports WHERE reporter = $1 AND created_at > $2`, [reporter, since]);
      return num(res.rows[0]?.n ?? 0);
    },
    async reopen(db, messageId) {
      const res = await db.query(`UPDATE chat_queue SET state = 'open', kind = 'report' WHERE message_id = $1 AND state = 'closed'`, [messageId]);
      return res.rowCount > 0;
    },
    async anonymise(db, subjectIds) {
      if (subjectIds.length === 0) return 0;
      const res = await db.query(`UPDATE chat_reports SET reporter = 'erased:' || gen_random_uuid()::text WHERE reporter = ANY($1::text[])`, [subjectIds]);
      return res.rowCount;
    },
  };
}

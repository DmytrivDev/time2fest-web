/**
 * Chat reports (SPEC-16 [П-8]; AC-26…AC-30, EC-6, EC-7, NFR-6), application ring.
 * - Target first (`reportTarget`): an invalid target → `not_found`; an own message → ok without a record ([А9]).
 * - Then, in one transaction under a per-reporter advisory lock (so parallel reports of one subject never pass the
 *   limit together): a repeat of the same (message, reporter) → ok, nothing stored, the rate untouched (AC-27); the
 *   sliding window of `reportLimit` per `reportWindowMinutes` (AC-28, values from the chat moderation settings); the
 *   row; the queue item upserted with the distinct reporter count (AC-26). A closed item reopens on a new report.
 * - After the commit, the night rule (AC-30): while `mode.unattended()`, distinct TRUSTED reporters ([А20]: an account,
 *   or a subject that is not a new author [А2]) after the item's `restored_at` (all, if never restored) reaching
 *   `nightReportHide` hide the message through the owner queue
 *   (`hideShown(id, 'auto-hidden')`: room `update hidden`, item `auto-hidden`).
 * The owner never sees reporter ids (the queue keeps only the count). Log lines carry event names only (NFR-6).
 * No module-level state: rate and counts live in Postgres, so routes in any bundle copy agree. SQL: `moderationStores.ts`.
 */
import type { ApiError } from '@time2fest/contracts';
import type { ChatModerationSettings } from '../domain/chat/moderationSettings';
import { nightCountBase, nightHide, reportRate, reportTarget, reportWindowSince } from '../domain/chat/reports';
import type { RightsDb } from '../rights/ports';
import type { ChatReportRow, MessageStore, ModePort, QueueStore, ReportStore } from './ports';
import type { ChatQueue } from './queue';

export interface ChatReportsDeps {
  db(): Promise<RightsDb>;
  messages: Pick<MessageStore, 'get'>;
  queue: Pick<QueueStore, 'upsert' | 'reopen'>;
  reports: ReportStore;
  ownerQueue: Pick<ChatQueue, 'hideShown'>;
  mode: ModePort;
  settings: { read(): Promise<Pick<ChatModerationSettings, 'reportLimit' | 'reportWindowMinutes' | 'nightReportHide' | 'newAuthorMessages'>> };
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
        if (item.state === 'closed') await deps.queue.reopen(q, messageId);
        // [А20]: only trusted reporters count toward the night rule; a fresh guest's report still feeds the queue.
        return { kind: 'added', sinceBase: await deps.reports.trustedReporters(q, messageId, nightCountBase(item.restoredAt), settings.newAuthorMessages) };
      });

      if (outcome.kind === 'limited') return { ok: false, error: { code: 'rate_limited', retryAfterMs: outcome.retryAfterMs } };
      // Reports never hide the project's own message (owner decision 2026-12-30); the badge is set by the server only.
      if (outcome.kind === 'added' && msg?.badges.includes('owner') !== true && nightHide(deps.mode.unattended(), outcome.sinceBase, settings.nightReportHide)) {
        await deps.ownerQueue.hideShown(messageId, 'auto-hidden').catch(() => deps.log.warn({ event: 'chat-report-hide-failed' }));
      }
      return OK;
    },
  };
}

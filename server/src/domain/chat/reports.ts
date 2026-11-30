/**
 * Chat reports (SPEC-16 [П-8]; AC-26…AC-30, EC-6, EC-7), ring 1: pure, `now` injected.
 * - `reportTarget`: a report is about a visible regular message of the same room (`targetOk`: not unknown, other room,
 *   system, hidden, deleted or held → `not-found`); a report on an own message is `own` (answered ok, nothing stored, [А9]).
 * - `reportRate`: at most `limit` new reports per reporter in the sliding window `(now − window, now]`; a refusal tells
 *   when the oldest report of the window leaves it.
 * - `nightHide`: while unattended, a message is hidden once `threshold` distinct reporters reported it after the last
 *   owner restore (or ever, if never restored) — evaluated on each report, so a message that already had them hides on
 *   the next one (EC-6, EC-7, [А17]).
 */
import { targetOk, type TargetMessage } from './targets';

export type ReportTarget = 'ok' | 'own' | 'not-found';

export interface ReportTargetMessage extends TargetMessage {
  subjectId: string | null;
}

export function reportTarget(msg: ReportTargetMessage | null | undefined, room: string, reporter: string): ReportTarget {
  if (!msg || !targetOk(msg, room)) return 'not-found';
  return msg.subjectId === reporter ? 'own' : 'ok';
}

/** The start of the window: reports with `created_at > since` count. */
export const reportWindowSince = (now: number, windowMinutes: number): number => now - windowMinutes * 60_000;

export type ReportRate = { ok: true } | { ok: false; retryAfterMs: number };

/**
 * `inWindow` = the reporter's reports with `created_at` in `(since, now]`, `oldestAt` = the oldest of them (null when
 * none). The next report is allowed while `inWindow < limit`; otherwise once the oldest leaves the window.
 */
export function reportRate(inWindow: number, oldestAt: number | null, now: number, limit: number, windowMinutes: number): ReportRate {
  if (inWindow < limit) return { ok: true };
  const windowMs = windowMinutes * 60_000;
  const leavesAt = (oldestAt ?? now) + windowMs;
  return { ok: false, retryAfterMs: Math.max(1, leavesAt - now) };
}

/** Reports created after this instant count for the night rule (EC-7); `-1` = all (times are non-negative). */
export const nightCountBase = (restoredAt: number | null): number => (restoredAt === null ? -1 : restoredAt);

/** Whether the night rule hides the message now (AC-30). */
export function nightHide(unattended: boolean, reportersSinceBase: number, threshold: number): boolean {
  return unattended && reportersSinceBase >= threshold;
}

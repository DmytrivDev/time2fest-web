/**
 * Payments schedule (SPEC-17 [П-5], [А9]; AC-29, AC-39), ring 1 — pure, every instant is the SERVER clock (NFR-6).
 *
 * - Expiry: an unfinished order lives 60 min (`ORDER_TTL_MS`); the `expire` job looks every minute.
 * - Reconciliation: daily at 03:00 UTC; hourly on the night (31.12 18:00 … 01.01 14:00 UTC). `reconcileDue` says
 *   whether the latest slot has not been run yet; the window is `[lastRunAt − 1 h, now]` (first run: the last 24 h;
 *   never more than 8 days back).
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** [А9]: an `open`/`pending` order older than this is expired (a `pending` one only after Creem says it is not paid). */
export const ORDER_TTL_MS = 60 * MIN;
export const EXPIRE_EVERY_MS = MIN;
/** How often the runner asks `reconcileDue`; the run itself follows the slots. */
export const RECONCILE_POLL_MS = MIN;
export const RECONCILE_OVERLAP_MS = HOUR;
export const RECONCILE_FIRST_LOOKBACK_MS = DAY;
export const RECONCILE_MAX_LOOKBACK_MS = 8 * DAY;
const DAILY_AT_MS = 3 * HOUR;

/** The instant at or before which an unfinished order is old enough to expire. */
export function expiryCutoff(now: number): number {
  return now - ORDER_TTL_MS;
}

/** 31.12 18:00 ≤ t < 01.01 14:00 UTC (any year): the hourly reconciliation night. */
export function isReconcileNight(t: number): boolean {
  const d = new Date(t);
  const month = d.getUTCMonth();
  const day = d.getUTCDate();
  const hour = d.getUTCHours();
  return (month === 11 && day === 31 && hour >= 18) || (month === 0 && day === 1 && hour < 14);
}

/** The latest reconciliation slot at or before `now`. */
export function lastReconcileSlot(now: number): number {
  if (isReconcileNight(now)) return Math.floor(now / HOUR) * HOUR;
  const slot = Math.floor(now / DAY) * DAY + DAILY_AT_MS;
  return now >= slot ? slot : slot - DAY;
}

/** True when the latest slot has not been run (`lastRunAt` before it, or never run). */
export function reconcileDue(now: number, lastRunAt: number | null): boolean {
  return lastRunAt === null || lastRunAt < lastReconcileSlot(now);
}

/** The `created_after/created_before` window of a run at `now`. */
export function reconcileWindow(now: number, lastRunAt: number | null): { from: number; to: number } {
  const start = (lastRunAt !== null && lastRunAt <= now ? lastRunAt : now - RECONCILE_FIRST_LOOKBACK_MS) - RECONCILE_OVERLAP_MS;
  return { from: Math.max(start, now - RECONCILE_MAX_LOOKBACK_MS), to: now };
}

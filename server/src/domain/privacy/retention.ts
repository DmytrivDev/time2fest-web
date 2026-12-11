/**
 * Retention periods of the Privacy policy (SPEC-20, FR-PRIV-06; `content/prelaunch/legal/privacy.*.md` `#keep`),
 * ring 1: pure, injected `now`. The ops job `privacy-retention` (`privacy/retention.ts`) turns these cut-offs into
 * deletes. Every period here is the one the policy promises; change the policy text and this file together.
 */

const DAY = 24 * 3_600_000;

/** Chat messages and reports: 30 days after sending, or 30 days after the end of the holiday ([А4]). */
export const CHAT_KEEP_MS = 30 * DAY;
/** Internal event outbox: a technical log, 14 days like the server logs ([А3]). */
export const EVENTS_KEEP_MS = 14 * DAY;
/** Expired sessions linger one day (a session refreshed at the edge of its expiry is never cut mid-request). */
export const SESSION_EXPIRED_GRACE_MS = DAY;
/** Orders, payment webhooks and the admin log: 3 years (accounting). 3 × 365 days: the shortest 3 calendar years. */
export const ACCOUNTING_KEEP_MS = 3 * 365 * DAY;
/** `order`-class idempotency records: a retry window, far above the 24 h the platform promises (AC-55 SPEC-02). */
export const IDEMPOTENCY_KEEP_MS = 7 * DAY;
/**
 * A guest with data and no activity is erased «no later than 13 months» after its last activity (FR-PRIV-06). 13 calendar
 * months are at least 393 days; 380 days leaves two weeks for the hourly batched walk to reach every guest (S20-01).
 */
export const GUEST_EXPIRY_MS = 380 * DAY;
/** Rows per step per run ([А7]); the tail goes on the next run. */
export const PRIVACY_BATCH = 5_000;

/** The holiday window of the current season (`domain/ops/schedule.ts` `celebrationWindow`). */
export interface HolidayWindow {
  start: number;
  end: number;
}

/**
 * When a chat message (or report) created at `createdAt` is due for deletion (AC-2): 30 days after creation; one created
 * inside the holiday window lives until 30 days after the window ends.
 */
export function chatDueAt(createdAt: number, window: HolidayWindow): number {
  const own = createdAt + CHAT_KEEP_MS;
  return createdAt >= window.start && createdAt <= window.end ? Math.max(own, window.end + CHAT_KEEP_MS) : own;
}

/**
 * The SQL cut-off of the chat step: a row is due when `created_at < before` and it is not inside a window still
 * protected (`protectFrom ≤ created_at ≤ protectTo`). The window is protected while `now < window.end + 30 days`.
 * Equivalent to `chatDueAt(created) <= now` for every `created`.
 */
export function chatCutoff(now: number, window: HolidayWindow): { before: number; protect: HolidayWindow | null } {
  const before = now - CHAT_KEEP_MS + 1;
  const protect = now < window.end + CHAT_KEEP_MS ? { start: window.start, end: window.end } : null;
  return { before, protect };
}

export const eventsBefore = (now: number): number => now - EVENTS_KEEP_MS;
export const sessionsBefore = (now: number): number => now - SESSION_EXPIRED_GRACE_MS;
export const accountingBefore = (now: number): number => now - ACCOUNTING_KEEP_MS;
export const idempotencyBefore = (now: number): number => now - IDEMPOTENCY_KEEP_MS;
export const guestExpiryBefore = (now: number): number => now - GUEST_EXPIRY_MS;

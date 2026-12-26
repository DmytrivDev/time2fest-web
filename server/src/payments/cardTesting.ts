/**
 * Card-testing guard (SPEC-17 [П-9], [А18], [А25]; AC-38), ring 3. Creem does not report declined cards, so the
 * signal is a burst of starts by NEW subjects (200 in 10 min: New Year night has real bursts of buyers, 2026-12-26) or of orders expired unpaid (10 in 10 min; the expiry
 * job of P8 calls `expiredUnpaid`). On the signal: `payments/card-testing` (`page`, once an hour) and `tightUntil =
 * now + 1 h`; while tight, a new subject's start also claims the rate row `checkout-start-tight` (5 per 10 min, by
 * subject and by `ipDay`). A "new subject" has no order created more than 10 min ago and no active pass — existing
 * buyers are never tightened. Windows and `tightUntil` live in the fast store on the SERVER clock (NFR-6).
 */
import type { FastStore } from '../ports';
import { checkLimit, type LimitResult } from '../platform/rateLimit';
import { rateLimitRegistry } from '../registries/rateLimits';
import type { AlarmInput } from '../ports';
import type { RightsDb } from '../rights/ports';
import { slidingWindow } from './window';

export const STARTS_WINDOW_MS = 10 * 60_000;
export const STARTS_THRESHOLD = 200;
export const EXPIRED_WINDOW_MS = 10 * 60_000;
export const EXPIRED_THRESHOLD = 10;
export const TIGHT_MS = 3_600_000;
export const NEW_SUBJECT_AGE_MS = 10 * 60_000;
const BUCKET_MS = 60_000;

export const CARD_TESTING_KEYS = {
  prefix: 'payments:card-testing',
  starts: 'payments:card-testing:starts',
  expired: 'payments:card-testing:expired',
  tightUntil: 'payments:card-testing:tight-until',
  raised: 'payments:card-testing:raised',
} as const;

const tightRow = rateLimitRegistry.find((r) => r.key === 'checkout-start-tight');

export interface CardTestingDeps {
  fast(): FastStore;
  memory(): FastStore;
  db(): Promise<RightsDb>;
  passes: { view(input: { accountId: string | null; device: string }): Promise<{ hasPass: boolean }> };
  alarm: { raise(a: AlarmInput): void };
  log: { info(fields: Record<string, unknown>): void };
}

export interface StartSubject {
  subject: string;
  accountId: string | null;
  device: string;
  /** The client's daily fingerprint (absent outside a request). */
  ipDay?: string | undefined;
}

export interface CardTesting {
  /** A new start (not a repeat of a client id): counts the signal for a new subject and applies the tightening. */
  admit(who: StartSubject, now: number): Promise<LimitResult>;
  /** One order expired without payment (P8's expiry job). */
  expiredUnpaid(now: number): Promise<void>;
  /** The end of the current tightening on the server clock, or null. */
  tightUntil(): Promise<number | null>;
  isNewSubject(who: StartSubject, now: number): Promise<boolean>;
  /** Forgets windows, the tightening and the alarm marks (tests). */
  reset(): Promise<void>;
}

export function createCardTesting(deps: CardTestingDeps): CardTesting {
  const starts = slidingWindow(deps.fast, CARD_TESTING_KEYS.starts, STARTS_WINDOW_MS, BUCKET_MS);
  const expired = slidingWindow(deps.fast, CARD_TESTING_KEYS.expired, EXPIRED_WINDOW_MS, BUCKET_MS);
  const metric = (result: string) => deps.log.info({ event: 'metric', metric: 'payments.cardTesting', result });

  async function tightUntil(): Promise<number | null> {
    const v = await deps.fast().get(CARD_TESTING_KEYS.tightUntil);
    return v === null || !Number.isFinite(Number(v)) ? null : Number(v);
  }

  /** Raises the guard unless it is already up; one alarm per raise (the hour mark is claimed by one node). */
  async function raise(now: number, details: { starts: number; expired: number }): Promise<void> {
    const until = await tightUntil();
    if (until !== null && now < until) return;
    const fast = deps.fast();
    if (!(await fast.setIfAbsent(`${CARD_TESTING_KEYS.raised}:${Math.floor(now / TIGHT_MS)}`, '1', TIGHT_MS * 2))) return;
    await fast.set(CARD_TESTING_KEYS.tightUntil, String(now + TIGHT_MS), TIGHT_MS * 2);
    deps.alarm.raise({ level: 'page', source: 'payments', code: 'payments/card-testing', details });
    metric('raised');
  }

  async function isNewSubject(who: StartSubject, now: number): Promise<boolean> {
    const db = await deps.db();
    const older = await db.query(`SELECT 1 FROM orders WHERE subject = $1 AND created_at < $2 LIMIT 1`, [who.subject, now - NEW_SUBJECT_AGE_MS]);
    if (older.rows.length > 0) return false;
    return !(await deps.passes.view({ accountId: who.accountId, device: who.device })).hasPass;
  }

  return {
    async admit(who, now) {
      if (!(await isNewSubject(who, now))) return { ok: true };
      const n = await starts.hit(now);
      if (n >= STARTS_THRESHOLD) await raise(now, { starts: n, expired: await expired.count(now) });
      const until = await tightUntil();
      if (until === null || now >= until || tightRow === undefined) return { ok: true };
      const verdict = await checkLimit(tightRow, { subject: who.subject, ...(who.ipDay !== undefined ? { ipDay: who.ipDay } : {}) }, { fast: deps.fast(), memory: deps.memory() });
      if (!verdict.ok) metric('throttled');
      return verdict;
    },
    async expiredUnpaid(now) {
      const n = await expired.hit(now);
      if (n >= EXPIRED_THRESHOLD) await raise(now, { starts: await starts.count(now), expired: n });
    },
    tightUntil,
    isNewSubject,
    async reset() {
      await deps.fast().deleteByPrefix(`${CARD_TESTING_KEYS.prefix}:`);
    },
  };
}

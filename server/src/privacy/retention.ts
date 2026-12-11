/**
 * Privacy retention (SPEC-20 W1, FR-PRIV-06; AC-1 … AC-12, AC-16), ring 3: the hourly ops job `privacy-retention`
 * under the lease `ops-privacy` deletes what the Privacy policy promises to delete (`domain/privacy/retention.ts`):
 * - `chat`: messages past their date (30 days, or 30 days after the holiday) with their reactions, reports, queue item
 *   and cached translations, in one transaction; replies to them lose the quoted excerpt and nick (EC-1);
 * - `auth-codes`: expired sign-in codes (`auth_verifications`);
 * - `sessions`: sessions expired over a day ago, except each user's latest one (guest activity is read from it, [А6]);
 * - `accounting`: orders (final states, dated by their last change), payment webhooks and admin-log rows older than 3 years;
 * - `events`: outbox rows older than 14 days, except each topic's latest one (topic versions keep growing, [А3]),
 *   which keeps only topic and version (payload emptied, S20-02);
 * - `passes`: unattached passes of an ended season lose their payment email and device ([А], AC-10);
 * - `idempotency`: `order`-class idempotency records older than 7 days.
 * Each step deletes at most `PRIVACY_BATCH` rows per run; a failing step is a log line (step + pg code, never data,
 * NFR-7) and does not stop the others. Time is the `now` passed in (the ticker passes the ops wall clock).
 */
import { chatCutoff, accountingBefore, eventsBefore, idempotencyBefore, PRIVACY_BATCH, sessionsBefore, type HolidayWindow } from '../domain/privacy/retention';
import type { RightsDb } from '../rights/ports';
import type { Logger } from '../ports';
import type { OpsLease } from '../ops/ports';

export const PRIVACY_RETENTION_EVERY_MS = 3_600_000;
const LEASE = 'ops-privacy' as const;
/** Longer than the run period: the holder renews it every hour. */
const LEASE_TTL_MS = 90 * 60_000;

export const PRIVACY_STEPS = ['chat', 'auth-codes', 'sessions', 'accounting', 'events', 'passes', 'idempotency'] as const;
export type PrivacyStep = (typeof PRIVACY_STEPS)[number];

export type PrivacyRetentionOutcome =
  | { result: 'idle' | 'not-held' }
  | { result: 'pruned'; removed: Partial<Record<PrivacyStep, number>>; failed: PrivacyStep[] };

export interface PrivacyRetentionJob {
  run(now: number): Promise<PrivacyRetentionOutcome>;
  /** Skips the hourly gate (the `ops-tick` door and tests). */
  runNow(now: number): Promise<PrivacyRetentionOutcome>;
  release(): Promise<void>;
}

export interface PrivacyRetentionDeps {
  lease: OpsLease;
  /** The main database (chat, auth, rights, payments and Payload tables share it). */
  db(): Promise<RightsDb>;
  /** The holiday window of the current season (fallback window without a catalog, AC-5). */
  window(now: number): Promise<HolidayWindow>;
  /** End (epoch ms) of the pass season `key`. */
  seasonEnd(key: string): number;
  log: Logger;
}

function codeOf(err: unknown): string {
  const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
  return typeof code === 'string' ? code : 'unknown';
}

/** S20-03: a big New Year night falls due on one day — up to this many chat batches per run (≈2.4 M rows a day). */
export const CHAT_BATCHES_PER_RUN = 20;

async function chatStep(db: RightsDb, now: number, window: HolidayWindow): Promise<number> {
  let total = 0;
  for (let i = 0; i < CHAT_BATCHES_PER_RUN; i += 1) {
    const n = await chatBatch(db, now, window);
    total += n;
    if (n < PRIVACY_BATCH) break;
  }
  return total;
}

async function chatBatch(db: RightsDb, now: number, window: HolidayWindow): Promise<number> {
  const { before, protect } = chatCutoff(now, window);
  return db.tx(async (q) => {
    const due = await q.query<{ id: string }>(
      `SELECT id FROM chat_messages
        WHERE created_at < $1 AND NOT ($2::bigint IS NOT NULL AND created_at BETWEEN $2::bigint AND $3::bigint)
        ORDER BY created_at LIMIT $4
        FOR UPDATE SKIP LOCKED`,
      [before, protect?.start ?? null, protect?.end ?? null, PRIVACY_BATCH],
    );
    const ids = due.rows.map((r) => r.id);
    if (ids.length === 0) return 0;
    await q.query('DELETE FROM chat_reactions WHERE message_id = ANY($1::text[])', [ids]);
    await q.query('DELETE FROM chat_reports WHERE message_id = ANY($1::text[])', [ids]);
    await q.query('DELETE FROM chat_queue WHERE message_id = ANY($1::text[])', [ids]);
    await q.query('DELETE FROM chat_translations WHERE message_id = ANY($1::text[])', [ids]);
    // EC-1: a reply outlives the message it quotes; the quote must not keep the text past its date.
    await q.query(
      `UPDATE chat_messages SET reply_to = reply_to || '{"nick":"","excerpt":""}'::jsonb
        WHERE reply_to->>'id' = ANY($1::text[]) AND NOT (id = ANY($1::text[]))`,
      [ids],
    );
    const res = await q.query('DELETE FROM chat_messages WHERE id = ANY($1::text[])', [ids]);
    return res.rowCount ?? 0;
  });
}

async function simpleDelete(db: RightsDb, sql: string, params: unknown[]): Promise<number> {
  const res = await db.query(sql, params);
  return res.rowCount ?? 0;
}

async function accountingStep(db: RightsDb, now: number): Promise<number> {
  const before = accountingBefore(now);
  const orders = await simpleDelete(
    db,
    `DELETE FROM orders WHERE id IN (
       SELECT id FROM orders WHERE GREATEST(created_at, updated_at) < $1 AND status NOT IN ('open', 'pending') ORDER BY created_at LIMIT $2)`,
    [before, PRIVACY_BATCH],
  );
  const hooks = await simpleDelete(
    db,
    'DELETE FROM payment_events WHERE id IN (SELECT id FROM payment_events WHERE received_at < $1 ORDER BY received_at LIMIT $2)',
    [before, PRIVACY_BATCH],
  );
  const audit = await simpleDelete(
    db,
    'DELETE FROM audit_log WHERE id IN (SELECT id FROM audit_log WHERE "at" < $1 ORDER BY "at" LIMIT $2)',
    [new Date(before), PRIVACY_BATCH],
  );
  return orders + hooks + audit;
}

async function passesStep(db: RightsDb, now: number, seasonEnd: (key: string) => number): Promise<number> {
  const seasons = await db.query<{ season: string }>(
    'SELECT DISTINCT season FROM passes WHERE attached_user_id IS NULL AND erased_at IS NULL',
  );
  const ended = seasons.rows.map((r) => r.season).filter((key) => {
    try {
      return seasonEnd(key) < now;
    } catch {
      return false; // An unreadable key is never guessed at.
    }
  });
  if (ended.length === 0) return 0;
  return simpleDelete(
    db,
    `UPDATE passes SET payment_email = NULL, device_id = NULL, erased_at = $3
      WHERE id IN (SELECT id FROM passes WHERE attached_user_id IS NULL AND erased_at IS NULL AND season = ANY($1::text[]) LIMIT $2)`,
    [ended, PRIVACY_BATCH, new Date(now)],
  );
}

export function createPrivacyRetentionJob(deps: PrivacyRetentionDeps): PrivacyRetentionJob {
  let lastRunAt: number | undefined;

  const steps: Record<PrivacyStep, (db: RightsDb, now: number) => Promise<number>> = {
    chat: async (db, now) => chatStep(db, now, await deps.window(now)),
    'auth-codes': (db, now) =>
      simpleDelete(
        db,
        'DELETE FROM auth_verifications WHERE id IN (SELECT id FROM auth_verifications WHERE expires_at < $1 LIMIT $2)',
        [new Date(now), PRIVACY_BATCH],
      ),
    sessions: (db, now) =>
      simpleDelete(
        db,
        `DELETE FROM user_sessions WHERE id IN (
           SELECT s.id FROM user_sessions s
            WHERE s.expires_at < $1
              AND EXISTS (SELECT 1 FROM user_sessions n WHERE n.user_id = s.user_id AND (n.updated_at, n.id) > (s.updated_at, s.id))
            LIMIT $2)`,
        [new Date(sessionsBefore(now)), PRIVACY_BATCH],
      ),
    accounting: accountingStep,
    events: async (db, now) => {
      const before = new Date(eventsBefore(now));
      const deleted = await simpleDelete(
        db,
        `DELETE FROM internal_events WHERE id IN (
           SELECT e.id FROM internal_events e
            WHERE e.committed_at < $1
              AND EXISTS (SELECT 1 FROM internal_events n WHERE n.topic = e.topic AND n.id > e.id)
            ORDER BY e.id LIMIT $2)`,
        [before, PRIVACY_BATCH],
      );
      // S20-02: the latest event of a quiet topic stays for its version, but not its payload (it may name a subject,
      // e.g. an event the erase itself published): after 14 days only topic and version remain.
      const emptied = await simpleDelete(db, 'UPDATE internal_events SET payload = NULL WHERE committed_at < $1 AND payload IS NOT NULL', [before]);
      return deleted + emptied;
    },
    passes: (db, now) => passesStep(db, now, deps.seasonEnd),
    idempotency: (db, now) =>
      simpleDelete(
        db,
        'DELETE FROM idempotency_records WHERE id IN (SELECT id FROM idempotency_records WHERE created_at < $1 ORDER BY created_at LIMIT $2)',
        [new Date(idempotencyBefore(now)), PRIVACY_BATCH],
      ),
  };

  const runNow = async (now: number): Promise<PrivacyRetentionOutcome> => {
    if (!(await deps.lease.acquire(LEASE, LEASE_TTL_MS))) return { result: 'not-held' };
    const db = await deps.db();
    const removed: Partial<Record<PrivacyStep, number>> = {};
    const failed: PrivacyStep[] = [];
    for (const step of PRIVACY_STEPS) {
      try {
        removed[step] = await steps[step](db, now);
      } catch (err) {
        failed.push(step);
        deps.log.warn({ event: 'privacy-retention', step, outcome: 'failed', pgCode: codeOf(err) });
      }
    }
    const total = Object.values(removed).reduce((s, n) => s + (n ?? 0), 0);
    if (total > 0) deps.log.info({ event: 'privacy-retention', outcome: 'pruned', ...removed });
    return { result: 'pruned', removed, failed };
  };

  return {
    runNow,
    async run(now) {
      if (lastRunAt !== undefined && Math.abs(now - lastRunAt) < PRIVACY_RETENTION_EVERY_MS) return { result: 'idle' };
      lastRunAt = now;
      return runNow(now);
    },
    async release() {
      await deps.lease.release(LEASE).catch(() => {});
    },
  };
}

/**
 * The payments runner (SPEC-17 [П-5]; AC-24, later AC-23, AC-29, AC-34…AC-39), ring 3. One ticker per process (every
 * 5 s) calls `tick(now)`; each job runs when it is due and under its own lease in the fast store, so one node runs a
 * job at a time and nodes space it by its interval. "Now" is the SERVER clock (NFR-6), unlike the ops jobs (wall
 * clock), so the runner is not an `OPS_JOBS` row. `tick(now, only)` runs the named jobs at once whatever their
 * interval (the `payments-tick` door, P9). A failing job is logged and never stops the others.
 *
 * Jobs of P5: `inbox-retry` (15 s) — `received` inbox rows older than 10 s go through the processor again; a row whose
 * 10th attempt fails raises `payments/inbox-stuck` (`page`) and is not retried any more (AC-24) until a manual resend
 * from the Creem dashboard revives it (`inboxStore.receive`, S17-04).
 * Jobs of P6: `refund-retry` (`refunds.ts`, AC-23) and `consent-mail-retry` (`consentMail.ts`, AC-63), every 15 min.
 * Job of P7: `health` (`health.ts`, 60 s, AC-34…AC-37) — the Creem check, auto resume and the long-pause alarm.
 * Jobs of P8: `expire` (`expire.ts`, 60 s, AC-29) and `reconcile` (`reconcile.ts`, polled every 60 s, runs on the
 * `reconcileDue` slots or when forced, AC-39).
 * Later phases add their jobs to the `jobs` array of `paymentsRunnerOf` (`endpoints/deps.ts`).
 */
import type { FastStore } from '../ports';
import type { RightsDb } from '../rights/ports';
import { INBOX_MAX_ATTEMPTS, inboxStore, type InboxStore } from './inbox';
import type { Processor } from './process';

export const PAYMENTS_TICK_MS = 5_000;
export const INBOX_RETRY_EVERY_MS = 15_000;
/** A `received` row younger than this is still in its inline run. */
export const INBOX_RETRY_AFTER_MS = 10_000;
export { INBOX_MAX_ATTEMPTS };
const INBOX_BATCH = 50;
const LEASE_TTL_MS = 60_000;

export interface PaymentsJob {
  name: string;
  everyMs: number;
  /** `forced` = the run was asked for by name (`tick(now, only)`), so a job with its own schedule runs anyway. */
  run(now: number, opts?: { forced: boolean }): Promise<void>;
}

export type JobResult = 'ran' | 'not-due' | 'busy' | 'failed';

export interface PaymentsRunnerDeps {
  jobs: readonly PaymentsJob[];
  fast: () => FastStore;
  log: { warn(fields: Record<string, unknown>): void };
  holderId: string;
}

export interface PaymentsRunner {
  tick(now: number, only?: readonly string[]): Promise<Record<string, JobResult>>;
}

export function createPaymentsRunner(deps: PaymentsRunnerDeps): PaymentsRunner {
  /** Last run per job on the server clock (this process); the lease spaces the nodes. */
  const lastRun = new Map<string, number>();

  async function runOne(job: PaymentsJob, now: number, forced: boolean): Promise<JobResult> {
    if (!forced) {
      const last = lastRun.get(job.name);
      if (last !== undefined && now - last < job.everyMs && now >= last) return 'not-due';
    }
    const fast = deps.fast();
    const leaseKey = `payments:lease:${job.name}`;
    const spacingKey = `payments:ran:${job.name}`;
    if (!forced && (await fast.get(spacingKey)) !== null) {
      lastRun.set(job.name, now);
      return 'not-due';
    }
    if (!(await fast.setIfAbsent(leaseKey, deps.holderId, LEASE_TTL_MS))) return 'busy';
    try {
      lastRun.set(job.name, now);
      await job.run(now, { forced });
      await fast.set(spacingKey, '1', job.everyMs);
      return 'ran';
    } catch (err) {
      deps.log.warn({ event: 'payments-job', job: job.name, result: 'failed', err });
      return 'failed';
    } finally {
      await fast.del(leaseKey).catch(() => undefined);
    }
  }

  return {
    async tick(now, only) {
      const out: Record<string, JobResult> = {};
      for (const job of deps.jobs) {
        if (only !== undefined && !only.includes(job.name)) continue;
        try {
          out[job.name] = await runOne(job, now, only !== undefined);
        } catch (err) {
          deps.log.warn({ event: 'payments-job', job: job.name, result: 'failed', err });
          out[job.name] = 'failed';
        }
      }
      return out;
    },
  };
}

export interface InboxRetryDeps {
  db(): Promise<RightsDb>;
  processor: Processor;
  alarm: { raise(a: { level: 'page' | 'log'; source: string; code: string; details?: Record<string, unknown> }): void };
  log: { warn(fields: Record<string, unknown>): void };
  inbox?: InboxStore;
}

/** `inbox-retry` (AC-24): every due `received` row once; `inbox-stuck` when its 10th attempt fails. */
export function inboxRetryJob(deps: InboxRetryDeps): PaymentsJob {
  const inbox = deps.inbox ?? inboxStore;
  return {
    name: 'inbox-retry',
    everyMs: INBOX_RETRY_EVERY_MS,
    async run(now) {
      const db = await deps.db();
      const rows = await inbox.due(db, now - INBOX_RETRY_AFTER_MS, INBOX_BATCH, { maxAttempts: INBOX_MAX_ATTEMPTS });
      for (const row of rows) {
        try {
          await deps.processor.process(row.id);
        } catch (err) {
          const after = await inbox.byId(db, row.id);
          const attempts = after?.attempts ?? row.attempts + 1;
          deps.log.warn({ event: 'inbox-retry', eventType: row.eventType, attempts, err });
          if (after?.state === 'received' && attempts >= INBOX_MAX_ATTEMPTS) {
            deps.alarm.raise({ level: 'page', source: 'payments', code: 'payments/inbox-stuck', details: { eventId: row.providerEventId, attempts } });
          }
        }
      }
    },
  };
}

/**
 * Creem failure signal and the payments autopause (SPEC-17 [П-8]; AC-13 count, AC-34 … AC-37, EC-11, EC-12), ring 3.
 *
 * - `record(report)` — every outcome of our Creem calls (the client's `onOutcome`): only a provider failure by [А17]
 *   (timeout, network, 5xx, 401/403, unparseable) counts; 400/404 describe the data we sent and are ignored, so
 *   bad client data never pauses payments. A 429 is our own request rate, driven by client starts (S17-01): it never
 *   counts toward the pause; 10 of them in 60 s raise `payments/creem-rate-limited` (`log`, at most once in 10 min). Failures go to a 60 s sliding window in the fast store (all nodes).
 *   The 3rd failure in 60 s trips the pause at once.
 * - `trip` — only while `payments` is on and no pause is set: `toggle(payments=false, 'auto')` (CAP-SITE, actor
 *   CAP-PAY, one journal row) and `payments/autopause` (`page`) once (only the toggle that changed raises it).
 * - job `health` (60 s): `GET /v1/products/<pass product>`; while the pause is `auto`, 5 min of consecutive healthy
 *   checks → `toggle(payments=true, 'auto')` + `payments/autoresume` (`page`, one per cycle); not resumed → `payments/autopause-long`
 *   (`page`) at 30 min and every 30 min after. A `manual` pause is never touched (AC-37): the job only clears its
 *   own marks; CAP-SITE also refuses an automatic resume over a manual pause.
 * "Now" is the server clock (NFR-6). The marks live in the fast store as server-clock instants.
 */
import type { Actor } from '../audit/ports';
import type { SiteRecord } from '../domain/site/snapshot';
import type { AlarmInput, FastStore } from '../ports';
import type { SiteResult } from '../site/service';
import type { CreemCallReport, CreemPort } from './ports';
import type { PaymentsJob } from './runner';
import { slidingWindow } from './window';

export const FAILURE_WINDOW_MS = 60_000;
export const FAILURE_THRESHOLD = 3;
export const HEALTH_EVERY_MS = 60_000;
export const RESUME_AFTER_MS = 5 * 60_000;
export const LONG_EVERY_MS = 30 * 60_000;
const FAILURE_BUCKET_MS = 5_000;
const MARK_TTL_MS = 7 * 24 * 3_600_000;
export const RATE_LIMITED_THRESHOLD = 10;
const RATE_LIMITED_ALARM_EVERY_MS = 10 * 60_000;
export const AUTORESUME = 'payments/autoresume';

/** Who pauses and resumes payments in the site journal. */
export const CAP_PAY_ACTOR: Actor = Object.freeze({ kind: 'system', id: 'payments', label: 'CAP-PAY' });

export const HEALTH_KEYS = {
  failures: 'payments:creem-fail',
  rateLimited: 'payments:creem-429',
  rateLimitedAt: 'payments:creem-429:alarm-at',
  pausedSince: 'payments:autopause:since',
  healthySince: 'payments:autopause:healthy-since',
  longAt: 'payments:autopause:long-at',
} as const;

type Alarm = AlarmInput;

export interface AutopauseDeps {
  fast(): FastStore;
  now(): number;
  site(): Promise<Pick<SiteRecord, 'switches' | 'paymentsPause' | 'productSelections'>>;
  /** `toggle({key:'payments', value, reason}, 'auto')` as CAP-PAY. */
  toggle(value: boolean, reason: string): Promise<SiteResult>;
  creem(): CreemPort | undefined;
  /** `CREEM_PRODUCT_PASS_ID` when no pass product is selected in the site. */
  productId(): string | undefined;
  alarm: { raise(a: Alarm): void };
  log: { info(fields: Record<string, unknown>): void; warn(fields: Record<string, unknown>): void };
}

export interface Autopause {
  /** The Creem client's `onOutcome`: never throws, never awaits the caller. */
  onOutcome(report: CreemCallReport): void;
  /** Counts one outcome; resolves once a trip (if any) is done. */
  record(report: CreemCallReport, now: number): Promise<void>;
  failureCount(now: number): Promise<number>;
  /** Pauses payments when they are on and unpaused; true when this call paused them. */
  trip(now: number, failures: number): Promise<boolean>;
  /** Forgets the window and the marks (tests). */
  reset(): Promise<void>;
  job: PaymentsJob;
}

const num = (v: string | null): number | null => (v === null || !Number.isFinite(Number(v)) ? null : Number(v));

export function createAutopause(deps: AutopauseDeps): Autopause {
  const window = slidingWindow(deps.fast, HEALTH_KEYS.failures, FAILURE_WINDOW_MS, FAILURE_BUCKET_MS);
  const limited = slidingWindow(deps.fast, HEALTH_KEYS.rateLimited, FAILURE_WINDOW_MS, FAILURE_BUCKET_MS);
  const metric = (name: string, result: string) => deps.log.info({ event: 'metric', metric: name, result });

  async function clearMarks(): Promise<void> {
    const fast = deps.fast();
    await fast.del(HEALTH_KEYS.pausedSince);
    await fast.del(HEALTH_KEYS.healthySince);
    await fast.del(HEALTH_KEYS.longAt);
  }

  async function trip(now: number, failures: number): Promise<boolean> {
    const record = await deps.site();
    // Only a running payments switch is paused: an off switch (manual pause, or never on) is not ours to touch.
    if (!record.switches.payments || record.paymentsPause !== null) return false;
    const r = await deps.toggle(false, 'creem-failures');
    if (!r.ok || !r.changed) return false;
    const fast = deps.fast();
    await fast.set(HEALTH_KEYS.pausedSince, String(now), MARK_TTL_MS);
    await fast.del(HEALTH_KEYS.healthySince);
    await fast.del(HEALTH_KEYS.longAt);
    deps.alarm.raise({ level: 'page', source: 'payments', code: 'payments/autopause', details: { failures } });
    metric('payments.autopause', 'paused');
    return true;
  }

  async function record(report: CreemCallReport, now: number): Promise<void> {
    const rateLimited = !report.ok && report.kind === 'http' && report.status === 429;
    metric('payments.creem', report.ok ? 'ok' : report.providerFailure ? 'failure' : rateLimited ? 'rate-limited' : 'rejected');
    if (rateLimited) {
      const n = await limited.hit(now);
      if (n < RATE_LIMITED_THRESHOLD) return;
      const fast = deps.fast();
      const last = num(await fast.get(HEALTH_KEYS.rateLimitedAt));
      if (last !== null && now - last < RATE_LIMITED_ALARM_EVERY_MS) return;
      await fast.set(HEALTH_KEYS.rateLimitedAt, String(now), MARK_TTL_MS);
      deps.alarm.raise({ level: 'log', source: 'payments', code: 'payments/creem-rate-limited', details: { count: n } });
      return;
    }
    if (report.ok || !report.providerFailure) return;
    const count = await window.hit(now);
    if (count >= FAILURE_THRESHOLD) await trip(now, count);
  }

  /** One `health` run while the pause is `auto`: resume after 5 healthy minutes, else the long alarm every 30 min. */
  async function whilePaused(now: number, healthy: boolean | undefined): Promise<void> {
    const fast = deps.fast();
    let since = num(await fast.get(HEALTH_KEYS.pausedSince));
    if (since === null) {
      since = now;
      await fast.set(HEALTH_KEYS.pausedSince, String(now), MARK_TTL_MS);
    }
    if (healthy === true) {
      let from = num(await fast.get(HEALTH_KEYS.healthySince));
      if (from === null) {
        from = now;
        await fast.set(HEALTH_KEYS.healthySince, String(now), MARK_TTL_MS);
      }
      if (now - from >= RESUME_AFTER_MS) {
        const r = await deps.toggle(true, 'creem-healthy');
        if (r.ok) {
          await clearMarks();
          if (r.changed) {
            // AC-36: the notice must reach Telegram, and only `page` does — so the code is a `page` (one per autopause
            // cycle: raised only when this toggle changed the switch).
            deps.log.info({ event: AUTORESUME });
            deps.alarm.raise({ level: 'page', source: 'payments', code: AUTORESUME });
            metric('payments.autopause', 'resumed');
          }
          return;
        }
      }
    } else {
      // A failed (or impossible) check breaks the healthy run.
      await fast.del(HEALTH_KEYS.healthySince);
    }
    const last = num(await fast.get(HEALTH_KEYS.longAt)) ?? since;
    if (now - last >= LONG_EVERY_MS) {
      await fast.set(HEALTH_KEYS.longAt, String(now), MARK_TTL_MS);
      deps.alarm.raise({ level: 'page', source: 'payments', code: 'payments/autopause-long', details: { minutes: Math.round((now - since) / 60_000) } });
      metric('payments.autopause', 'long');
    }
  }

  const job: PaymentsJob = {
    name: 'health',
    everyMs: HEALTH_EVERY_MS,
    async run(now) {
      const record = await deps.site();
      const creem = deps.creem();
      const productId = record.productSelections.pass?.productId ?? deps.productId();
      let healthy: boolean | undefined;
      if (creem !== undefined && productId !== undefined) {
        // The outcome also reaches the failure window through the client's `onOutcome`.
        const outcome = await creem.getProduct(productId);
        healthy = outcome.ok || !outcome.providerFailure;
      }
      if (record.paymentsPause === 'manual') {
        await clearMarks();
        return;
      }
      if (record.paymentsPause === 'auto') {
        await whilePaused(now, healthy);
        return;
      }
      const failures = await window.count(now);
      if (failures >= FAILURE_THRESHOLD) await trip(now, failures);
    },
  };

  return {
    onOutcome(report) {
      record(report, deps.now()).catch((err: unknown) => deps.log.warn({ event: 'payments-failure-window', result: 'failed', err }));
    },
    record,
    failureCount: (now) => window.count(now),
    trip,
    async reset() {
      await window.clear();
      await limited.clear();
      await deps.fast().del(HEALTH_KEYS.rateLimitedAt);
      await clearMarks();
    },
    job,
  };
}

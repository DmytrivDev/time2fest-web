/**
 * Auto-refunds (SPEC-17 W19, W21; [П-6], [А10], [А27]; AC-20…AC-23, AC-48, EC-8, EC-13), ring 3.
 *
 * `requestAutoRefund(orderId)` — for a `paid` order marked `refundNeeded` / `refundDue` (and not given up): under the
 * order's row lock (so two callers never refund twice) one `POST /v1/refunds {transaction_id}`; `pending|succeeded` →
 * `refundRequested`; `failed|requiresAction|canceled`, an error, `429`, no client or no transaction id → `refundDue`
 * (+ `refund_due_since` on the first failure, alarm `payments/refund-due` once per order). The wire status stays `paid`
 * until `refund.created` sets `refunded` ([А2]). Then the `passRefundAuto` mail, once per order (`refund_mail_at`,
 * deterministic id), best-effort: a failed send is logged, never blocks the refund ([П-7]).
 *
 * Job `refund-retry` (15 min): `refundDue` orders whose last attempt is ≥15 min old are retried; 24 h after the first
 * failure → `payments/refund-overdue` (`page`, once) and no more retries (the owner refunds in the Creem dashboard);
 * `refundNeeded` orders older than a minute (a crash between the commit and the call) are healed. Metric
 * `payments.refunds`. Emails are never logged.
 */
import type { MailService } from '../mail/ports';
import { passRefundAutoMail } from '../mail/templates/passRefundAuto';
import type { RightsDb, RightsQuery } from '../rights/ports';
import { publishOrderChanged, type OrderEventsPort } from './events';
import type { CreemPort } from './ports';
import type { PaymentsJob } from './runner';
import { ordersStore, type OrderRow, type OrdersStore } from './store';

export const REFUND_RETRY_EVERY_MS = 15 * 60_000;
export const REFUND_OVERDUE_AFTER_MS = 24 * 60 * 60_000;
/** A `refundNeeded` row this old was not picked up by its inline call (a crash): the job heals it. */
export const REFUND_NEEDED_STALE_MS = 60_000;
const BATCH = 50;

type AlarmPort = { raise(a: { level: 'page' | 'log'; source: string; code: string; details?: Record<string, unknown> }): void };
type LogPort = { info(fields: Record<string, unknown>): void; warn(fields: Record<string, unknown>): void };

/** The mail side of the payments mails: the service (absent without SMTP) and the sender address. */
export interface PaymentsMailPort {
  service(): MailService | undefined;
  from(): string;
}

export interface RefundsDeps {
  db(): Promise<RightsDb>;
  now(): number;
  creem(): CreemPort | undefined;
  mail: PaymentsMailPort;
  /** `payments.order-changed` `refund-started` after commit (SPEC-19 W11); absent = not published. */
  events?: OrderEventsPort;
  alarm: AlarmPort;
  log: LogPort;
  orders?: OrdersStore;
}

export type RefundOutcome = 'requested' | 'due' | 'skipped';

export interface Refunds {
  requestAutoRefund(orderId: string): Promise<RefundOutcome>;
  /** The `passRefundAuto` mail of an order marked for an auto-refund, once (`refund_mail_at`); `true` when sent now. */
  sendRefundMail(orderId: string): Promise<boolean>;
}

const PENDING_INTERNALS = new Set(['refundNeeded', 'refundDue']);

export function createRefunds(deps: RefundsDeps): Refunds {
  const orders = deps.orders ?? ordersStore;
  const metric = (result: string) => deps.log.info({ event: 'metric', metric: 'payments.refunds', result });

  async function sendRefundMail(orderId: string): Promise<boolean> {
    const db = await deps.db();
    const row = await orders.byId(db, orderId);
    if (row === null || row.refundMailAt !== null || row.email === null || row.refundReason === null) return false;
    const mail = deps.mail.service();
    if (mail === undefined) {
      deps.log.warn({ event: 'payments-mail', mail: 'passRefundAuto', result: 'no-mail', orderId });
      return false;
    }
    const res = await mail.send(
      passRefundAutoMail({ orderId: row.id, from: deps.mail.from(), to: row.email, priceCents: row.priceCents, currency: row.currency, reason: row.refundReason, locale: row.locale, tier: row.tier }),
    );
    if (!res.ok) {
      deps.log.warn({ event: 'payments-mail', mail: 'passRefundAuto', result: res.reason, orderId });
      return false;
    }
    await orders.markOnce(db, row.id, 'refundMailAt', deps.now());
    return true;
  }

  async function attempt(q: RightsQuery, row: OrderRow): Promise<{ ok: boolean; detail: string }> {
    const creem = deps.creem();
    if (creem === undefined) return { ok: false, detail: 'payments-off' };
    if (row.creemTransactionId === null) return { ok: false, detail: 'no-transaction' };
    const out = await creem.refund(row.creemTransactionId);
    if (!out.ok) return { ok: false, detail: out.kind === 'http' ? `http-${out.status}` : out.kind };
    const status = out.data.status;
    return { ok: status === 'pending' || status === 'succeeded', detail: status };
  }

  async function requestAutoRefund(orderId: string): Promise<RefundOutcome> {
    const db = await deps.db();
    const res = await db.tx(async (q: RightsQuery) => {
      const row = await orders.lockForUpdate(q, orderId);
      if (row === null || row.status !== 'paid' || row.internal === null || !PENDING_INTERNALS.has(row.internal) || row.refundOverdueAt !== null) return null;
      const got = await attempt(q, row);
      const now = Math.max(deps.now(), row.updatedAt);
      const firstDue = !got.ok && row.refundDueSince === null;
      const next = await orders.update(
        q,
        row.id,
        'paid',
        got.ok
          ? { internal: 'refundRequested', refundAttempts: row.refundAttempts + 1, updatedAt: now }
          : { internal: 'refundDue', refundDueSince: row.refundDueSince ?? now, refundAttempts: row.refundAttempts + 1, updatedAt: now },
      );
      // The first entry into `refundRequested|refundDue` (from `refundNeeded`) = the server started the refund ([А6]).
      return next === null ? null : { ok: got.ok, detail: got.detail, firstDue, started: row.internal === 'refundNeeded' ? next : null };
    });
    if (res === null) return 'skipped';
    if (res.started !== null) await publishOrderChanged(deps.events, deps.log, res.started, 'refund-started');
    if (res.ok) metric('requested');
    else {
      metric('due');
      deps.log.warn({ event: 'payments-refund', result: 'due', orderId, detail: res.detail });
      if (res.firstDue) deps.alarm.raise({ level: 'page', source: 'payments', code: 'payments/refund-due', details: { orderId } });
    }
    try {
      await sendRefundMail(orderId);
    } catch (err) {
      deps.log.warn({ event: 'payments-mail', mail: 'passRefundAuto', result: 'failed', orderId, err });
    }
    return res.ok ? 'requested' : 'due';
  }

  return { requestAutoRefund, sendRefundMail };
}

export interface RefundRetryDeps {
  db(): Promise<RightsDb>;
  refunds: Refunds;
  alarm: AlarmPort;
  log: LogPort;
  orders?: OrdersStore;
}

/** `refund-retry` (AC-23): retries `refundDue` every 15 min up to 24 h, then `refund-overdue` once; heals stale `refundNeeded`. */
export function refundRetryJob(deps: RefundRetryDeps): PaymentsJob {
  const orders = deps.orders ?? ordersStore;
  return {
    name: 'refund-retry',
    everyMs: REFUND_RETRY_EVERY_MS,
    async run(now) {
      const db = await deps.db();
      for (const row of await orders.refundsDue(db, BATCH)) {
        try {
          if (row.internal === 'refundDue' && row.refundDueSince !== null && now - row.refundDueSince >= REFUND_OVERDUE_AFTER_MS) {
            if (await orders.markOnce(db, row.id, 'refundOverdueAt', now)) {
              deps.alarm.raise({ level: 'page', source: 'payments', code: 'payments/refund-overdue', details: { orderId: row.id } });
              deps.log.info({ event: 'metric', metric: 'payments.refunds', result: 'overdue' });
            }
            continue;
          }
          const age = now - row.updatedAt;
          if (row.internal === 'refundDue' && age < REFUND_RETRY_EVERY_MS) continue;
          if (row.internal === 'refundNeeded' && age < REFUND_NEEDED_STALE_MS) continue;
          await deps.refunds.requestAutoRefund(row.id);
        } catch (err) {
          deps.log.warn({ event: 'refund-retry', result: 'failed', orderId: row.id, err });
        }
      }
    },
  };
}

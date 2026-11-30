/**
 * Expiry job (SPEC-17 [А9]; AC-29, EC-1), ring 3. Every minute on the SERVER clock (NFR-6):
 * - an `open` order older than 60 min never got a Creem session → `expired` without a Creem call;
 * - a `pending` order whose `pending_since` is 60 min old → `GET /v1/checkouts?checkout_id`:
 *   `pending|expired` → `expired` (published by `transition`) and one card-testing signal (`expiredUnpaid`, [П-9]);
 *   `completed` → stays `pending` (only the signed webhook issues, DR-10) and `payments/reconcile` for this order id,
 *   at most once a day per order; `processing` or a Creem failure → stays `pending` until the next run.
 * The job never grants or refunds.
 */
import type { AlarmInput, FastStore } from '../ports';
import type { RightsDb } from '../rights/ports';
import { EXPIRE_EVERY_MS, expiryCutoff } from '../domain/payments/schedule';
import type { CardTesting } from './cardTesting';
import type { CreemPort } from './ports';
import type { PaymentsJob } from './runner';
import type { PaymentsService } from './service';

const EXPIRE_BATCH = 50;
const COMPLETED_ALARM_TTL_MS = 24 * 3_600_000;
export const EXPIRE_KEYS = { completedAlarm: 'payments:expire:completed' } as const;

export interface ExpireDeps {
  db(): Promise<RightsDb>;
  creem(): CreemPort | undefined;
  payments: Pick<PaymentsService, 'transition'>;
  cardTesting: Pick<CardTesting, 'expiredUnpaid'>;
  fast(): FastStore;
  alarm: { raise(a: AlarmInput): void };
  log: { info(fields: Record<string, unknown>): void; warn(fields: Record<string, unknown>): void };
}

interface Due {
  id: string;
  status: 'open' | 'pending';
  checkoutId: string | null;
}

export function expireJob(deps: ExpireDeps): PaymentsJob {
  const metric = (result: string) => deps.log.info({ event: 'metric', metric: 'payments.expire', result });

  async function expire(id: string, unpaidSignal: boolean, now: number): Promise<void> {
    const r = await deps.payments.transition(id, { type: 'expire' });
    if (r === null || !('row' in r) || !r.changed) return;
    metric('expired');
    if (unpaidSignal) await deps.cardTesting.expiredUnpaid(now);
  }

  return {
    name: 'expire',
    everyMs: EXPIRE_EVERY_MS,
    async run(now) {
      const db = await deps.db();
      const cutoff = expiryCutoff(now);
      const res = await db.query<{ id: string; status: 'open' | 'pending'; creem_checkout_id: string | null }>(
        `SELECT id::text AS id, status, creem_checkout_id FROM orders
          WHERE (status = 'open' AND created_at <= $1) OR (status = 'pending' AND pending_since <= $1)
          ORDER BY COALESCE(pending_since, created_at) LIMIT $2`,
        [cutoff, EXPIRE_BATCH],
      );
      const due: Due[] = res.rows.map((r) => ({ id: r.id, status: r.status, checkoutId: r.creem_checkout_id }));
      for (const order of due) {
        if (order.status === 'open' || order.checkoutId === null) {
          await expire(order.id, false, now);
          continue;
        }
        const creem = deps.creem();
        if (creem === undefined) {
          metric('kept');
          continue;
        }
        const out = await creem.getCheckout(order.checkoutId);
        if (!out.ok) {
          // AC-29: Creem unavailable → the order stays `pending` until the next run.
          deps.log.warn({ event: 'payments-expire', orderId: order.id, result: 'creem-failed', kind: out.kind, ...(out.status !== undefined ? { status: out.status } : {}) });
          metric('kept');
          continue;
        }
        const status = out.data.status;
        if (status === 'pending' || status === 'expired') {
          await expire(order.id, true, now);
        } else if (status === 'completed') {
          // Paid in Creem, no webhook yet: never issue here (DR-10); tell the operator once a day.
          if (await deps.fast().setIfAbsent(`${EXPIRE_KEYS.completedAlarm}:${order.id}`, '1', COMPLETED_ALARM_TTL_MS)) {
            deps.alarm.raise({ level: 'page', source: 'payments', code: 'payments/reconcile', details: { orderId: order.id, kind: 'paid-not-issued' } });
          }
          metric('completed-kept');
        } else {
          metric('kept');
        }
      }
    },
  };
}

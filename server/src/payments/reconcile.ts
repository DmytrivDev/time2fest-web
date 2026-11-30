/**
 * Reconciliation job (SPEC-17 [П-5]; AC-39, DR-10), ring 3. Daily at 03:00 UTC, hourly on the New Year night
 * (`reconcileDue`, pure); the door `payments-tick` forces a run. Reads `GET /v1/transactions/search` over
 * `[lastRunAt − 1 h, now]` through every page (50 a page) and finds:
 * - `paid-not-issued` — a paid Creem transaction without a paid order of ours (the order is found by transaction id,
 *   Creem order id, or — for orders still `open/pending/expired/cancelled` — by asking Creem for their checkout);
 * - `issued-unpaid` — a granted paid order whose transaction Creem does not show as paid (looked up one by one when it
 *   is not in the window);
 * - `refunded-active` — a Creem `refunded|chargedBack` transaction while the order's pass is still active.
 * All findings → ONE `payments/reconcile` (`page`): `orderId`/`kind` of the first finding for the message, the first
 * 20 ids and the count of the rest in the details and in the `payments-reconcile` log line. It never grants, revokes or
 * refunds (DR-10: the owner resends the event from the Creem dashboard). A Creem failure throws → the run is retried by
 * the next poll (the last run instant is saved only after a complete run).
 */
import { grantRefSql } from '../domain/payments/grantRef';
import type { AlarmInput, FastStore } from '../ports';
import type { RightsDb } from '../rights/ports';
import { RECONCILE_POLL_MS, reconcileDue, reconcileWindow } from '../domain/payments/schedule';
import type { CreemPort, CreemTransaction } from './ports';
import type { PaymentsJob } from './runner';

export const RECONCILE_PAGE_SIZE = 50;
const MAX_PAGES = 200;
const MAX_LISTED = 20;
/** Unfinished orders asked about one by one when a paid transaction has no order. */
const MAX_CHECKOUT_LOOKUPS = 100;
export const RECONCILE_KEYS = { lastRunAt: 'payments:reconcile:last-run' } as const;
const LAST_RUN_TTL_MS = 30 * 24 * 3_600_000;

const PAID = new Set(['paid', 'partialRefund']);
const REFUNDED = new Set(['refunded', 'chargedBack', 'chargeback']);

export type ReconcileKind = 'paid-not-issued' | 'issued-unpaid' | 'refunded-active';

export interface ReconcileFinding {
  kind: ReconcileKind;
  /** Our order id, or `tx:<Creem transaction id>` when no order of ours is known. */
  id: string;
}

export interface ReconcileDeps {
  db(): Promise<RightsDb>;
  creem(): CreemPort | undefined;
  fast(): FastStore;
  alarm: { raise(a: AlarmInput): void };
  log: { info(fields: Record<string, unknown>): void; warn(fields: Record<string, unknown>): void };
}

export interface Reconcile {
  job: PaymentsJob;
  /** One run over the window ending at `now` (whatever the schedule); returns the findings. */
  run(now: number): Promise<ReconcileFinding[]>;
  lastRunAt(): Promise<number | null>;
  /** Forgets the last run (tests). */
  reset(): Promise<void>;
}

interface OrderLite {
  id: string;
  status: string;
  internal: string | null;
  txId: string | null;
  creemOrderId: string | null;
  checkoutId: string | null;
  passActive: boolean;
}

/** UTC-offset date-time, as Creem asks (`+` is sent as `%2B` by the query encoder). */
const iso = (t: number) => new Date(t).toISOString().replace('Z', '+00:00');

class CreemUnavailable extends Error {}

export function createReconcile(deps: ReconcileDeps): Reconcile {
  const metric = (result: string) => deps.log.info({ event: 'metric', metric: 'payments.reconcile', result });

  async function lastRunAt(): Promise<number | null> {
    const v = await deps.fast().get(RECONCILE_KEYS.lastRunAt);
    return v === null || !Number.isFinite(Number(v)) ? null : Number(v);
  }

  async function transactions(creem: CreemPort, from: number, to: number): Promise<CreemTransaction[]> {
    const out: CreemTransaction[] = [];
    let page: number | null = 1;
    for (let n = 0; page !== null && n < MAX_PAGES; n++) {
      const r = await creem.searchTransactions({ createdAfter: iso(from), createdBefore: iso(to), pageNumber: page, pageSize: RECONCILE_PAGE_SIZE });
      if (!r.ok) throw new CreemUnavailable(r.kind);
      out.push(...r.data.items);
      page = r.data.nextPage !== null && r.data.nextPage > page ? r.data.nextPage : null;
    }
    return out;
  }

  const SELECT = `o.id::text AS id, o.status, o.internal, o.creem_transaction_id, o.creem_order_id, o.creem_checkout_id,
     EXISTS (SELECT 1 FROM passes p WHERE p.grant_ref = ${grantRefSql('o')} AND p.revoked_at IS NULL AND p.erased_at IS NULL) AS pass_active`;
  const lite = (r: Record<string, unknown>): OrderLite => ({
    id: String(r.id),
    status: String(r.status),
    internal: r.internal === null ? null : String(r.internal),
    txId: r.creem_transaction_id === null ? null : String(r.creem_transaction_id),
    creemOrderId: r.creem_order_id === null ? null : String(r.creem_order_id),
    checkoutId: r.creem_checkout_id === null ? null : String(r.creem_checkout_id),
    passActive: r.pass_active === true,
  });

  async function run(now: number): Promise<ReconcileFinding[]> {
    const creem = deps.creem();
    if (creem === undefined) {
      metric('no-client');
      return [];
    }
    const window = reconcileWindow(now, await lastRunAt());
    const txs = (await transactions(creem, window.from, window.to)).filter((t) => t.type === 'payment');
    const db = await deps.db();

    const txIds = txs.map((t) => t.id);
    const creemOrderIds = txs.map((t) => t.orderId).filter((v): v is string => v !== undefined);
    const known = (
      await db.query(`SELECT ${SELECT} FROM orders o WHERE o.creem_transaction_id = ANY($1::text[]) OR o.creem_order_id = ANY($2::text[])`, [txIds, creemOrderIds])
    ).rows.map(lite);
    const byTx = new Map<string, OrderLite>();
    for (const o of known) {
      if (o.txId !== null) byTx.set(o.txId, o);
    }
    for (const t of txs) {
      if (byTx.has(t.id) || t.orderId === undefined) continue;
      const o = known.find((k) => k.creemOrderId === t.orderId);
      if (o) byTx.set(t.id, o);
    }

    const findings: ReconcileFinding[] = [];
    const seen = new Set<string>();
    const add = (kind: ReconcileKind, id: string) => {
      const key = `${kind}:${id}`;
      if (seen.has(key)) return;
      seen.add(key);
      findings.push({ kind, id });
    };

    // Paid in Creem, not issued: unknown transactions are matched against unfinished orders through their checkout.
    const unmatchedPaid = txs.filter((t) => PAID.has(t.status) && !byTx.has(t.id));
    if (unmatchedPaid.length > 0) {
      const candidates = (
        await db.query(
          `SELECT ${SELECT} FROM orders o
            WHERE o.status IN ('open', 'pending', 'expired', 'cancelled') AND o.creem_checkout_id IS NOT NULL
              AND o.created_at >= $1 AND o.created_at <= $2
            ORDER BY o.created_at DESC LIMIT $3`,
          [window.from - 86_400_000, window.to, MAX_CHECKOUT_LOOKUPS],
        )
      ).rows.map(lite);
      for (const c of candidates) {
        if (unmatchedPaid.every((t) => byTx.has(t.id))) break;
        const r = await creem.getCheckout(c.checkoutId!);
        if (!r.ok) {
          if (r.providerFailure) throw new CreemUnavailable(r.kind);
          continue;
        }
        if (r.data.transactionId !== undefined) byTx.set(r.data.transactionId, c);
      }
    }
    for (const t of txs) {
      const o = byTx.get(t.id);
      if (PAID.has(t.status)) {
        if (o === undefined) add('paid-not-issued', `tx:${t.id}`);
        else if (o.status !== 'paid' && o.status !== 'refunded') add('paid-not-issued', o.id);
      } else if (REFUNDED.has(t.status) && o !== undefined && o.passActive) {
        add('refunded-active', o.id);
      }
    }

    // Issued without payment: granted paid orders of the window whose transaction is not paid in Creem.
    const issued = (
      await db.query(
        `SELECT ${SELECT} FROM orders o WHERE o.status = 'paid' AND o.internal IS NULL AND o.paid_at >= $1 AND o.paid_at <= $2`,
        [window.from, window.to],
      )
    ).rows.map(lite);
    const txById = new Map(txs.map((t) => [t.id, t]));
    for (const o of issued) {
      if (o.txId === null) {
        add('issued-unpaid', o.id);
        continue;
      }
      let t = txById.get(o.txId);
      if (t === undefined) {
        const r = await creem.getTransaction(o.txId);
        if (!r.ok) {
          if (r.providerFailure) throw new CreemUnavailable(r.kind);
          if (r.status === 404) add('issued-unpaid', o.id);
          continue;
        }
        t = r.data;
      }
      if (REFUNDED.has(t.status)) {
        if (o.passActive) add('refunded-active', o.id);
      } else if (!PAID.has(t.status)) {
        add('issued-unpaid', o.id);
      }
    }

    if (findings.length > 0) {
      const listed = findings.slice(0, MAX_LISTED);
      const more = findings.length - listed.length;
      const first = findings[0]!;
      deps.alarm.raise({
        level: 'page',
        source: 'payments',
        code: 'payments/reconcile',
        details: { orderId: first.id, kind: first.kind, count: findings.length, orderIds: listed.map((f) => f.id), more },
      });
      deps.log.warn({ event: 'payments-reconcile', count: findings.length, findings: listed, more });
      metric('found');
    } else {
      metric('clean');
    }
    await deps.fast().set(RECONCILE_KEYS.lastRunAt, String(now), LAST_RUN_TTL_MS);
    return findings;
  }

  return {
    job: {
      name: 'reconcile',
      everyMs: RECONCILE_POLL_MS,
      async run(now, opts) {
        if (opts?.forced !== true && !reconcileDue(now, await lastRunAt())) return;
        await run(now);
      },
    },
    run,
    lastRunAt,
    async reset() {
      await deps.fast().del(RECONCILE_KEYS.lastRunAt);
    },
  };
}

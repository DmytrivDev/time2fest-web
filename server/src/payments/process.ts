/**
 * The Creem event processor (SPEC-17 [П-3], [П-4], [А5]…[А7], [А16]; AC-16…AC-19, AC-25, AC-27, EC-2, EC-3, EC-5, EC-9,
 * EC-10), ring 3. Runs one `received` inbox row: inline after the webhook commit, and again from the `inbox-retry`
 * job until it settles.
 * - Other event types → `ignored` (AC-25). `refund.created` / `dispute.created` stay `received` untouched until P6
 *   (W20) handles them (no attempt is counted, so they never page `inbox-stuck`).
 * - The order: by `request_id`, else `metadata.orderId`, else (refund/dispute) the transaction id; none →
 *   `unmatched` + `payments/unknown-order` (AC-19).
 * - `checkout.completed`: match ([W10]), account gone, pass already owned → the order state machine under the row
 *   lock (paid fields patched in the same write, `paidAt` = the event instant, [А5]); AFTER commit the grant
 *   (idempotent by `creem:<orderId>`), so a crash between the two is healed by the retry. A grant refused as
 *   `pass-owned` (two tabs, a race) flags the order `refundNeeded`.
 * - A throw leaves the row `received` (the retry job runs it again); the row is `processed` only after the effects.
 * Emails are never logged.
 */
import type { OrderEffect } from '../domain/payments/order';
import { rank } from '../domain/payments/order';
import { matchPayment } from '../domain/payments/match';
import type { GrantResult, PassHolder, PassSource } from '../rights/passes';
import type { RightsDb, RightsQuery } from '../rights/ports';
import { inboxStore, type EventProjection, type InboxRow, type InboxStore } from './inbox';
import type { PaymentsService } from './service';
import { ordersStore, type OrderRow, type OrdersStore } from './store';

export interface ProcessorDeps {
  db(): Promise<RightsDb>;
  now(): number;
  payments: Pick<PaymentsService, 'transition' | 'flagRefund'>;
  passes: {
    view(input: { accountId: string | null; device: string }): Promise<{ hasPass: boolean }>;
    passOwnedByEmail(email: string): Promise<boolean>;
    grantPass(input: { holder: PassHolder; source: PassSource; grantRef: string; issuedAt?: number }): Promise<GrantResult>;
  };
  alarm: { raise(a: { level: 'page' | 'log'; source: string; code: string; details?: Record<string, unknown> }): void };
  log: { info(fields: Record<string, unknown>): void; warn(fields: Record<string, unknown>): void };
  inbox?: InboxStore;
  orders?: OrdersStore;
}

/** What one run did: the final inbox state, `deferred` (a P6 type left `received`) or `gone` (not `received` any more). */
export type ProcessOutcome = 'processed' | 'ignored' | 'unmatched' | 'deferred' | 'gone';

/** Event types handled by P6 (W20); left `received` until then. */
export const DEFERRED_EVENT_TYPES: ReadonlySet<string> = new Set(['refund.created', 'dispute.created']);
const HANDLED: ReadonlySet<string> = new Set(['checkout.completed']);

export const grantRefOf = (orderId: string): string => `creem:${orderId}`;

export interface Processor {
  process(inboxId: string): Promise<ProcessOutcome>;
}

export function createProcessor(deps: ProcessorDeps): Processor {
  const inbox = deps.inbox ?? inboxStore;
  const orders = deps.orders ?? ordersStore;
  const metric = (name: string, result: string) => deps.log.info({ event: 'metric', metric: name, result });

  async function findOrder(q: RightsQuery, p: EventProjection): Promise<OrderRow | null> {
    for (const id of [p.requestId, p.metadataOrderId]) {
      if (id === undefined) continue;
      const row = await orders.byId(q, id);
      if (row !== null) return row;
    }
    if (p.eventType !== 'checkout.completed' && p.transactionId !== undefined) {
      const res = await q.query<{ id: string }>(`SELECT id::text AS id FROM orders WHERE creem_transaction_id = $1 LIMIT 1`, [p.transactionId]);
      const id = res.rows[0]?.id;
      if (id !== undefined) return orders.byId(q, id);
    }
    return null;
  }

  async function accountExists(q: RightsQuery, accountId: string): Promise<boolean> {
    const res = await q.query(`SELECT 1 FROM users WHERE id::text = $1`, [accountId]);
    return res.rowCount > 0;
  }

  function runEffects(order: OrderRow, effects: readonly OrderEffect[]): void {
    for (const e of effects) {
      if (e.kind === 'alarm') deps.alarm.raise({ level: 'page', source: 'payments', code: e.code, details: { orderId: order.id } });
      // `autoRefund`: the order is committed `refundNeeded`; the refund call and its mail are P6 (W19, W21).
    }
  }

  async function completed(q: RightsDb, order: OrderRow, p: EventProjection): Promise<void> {
    const match = matchPayment({ productId: order.creemProductId, priceCents: order.priceCents, currency: order.currency }, { productId: p.productId, amount: p.amount, currency: p.currency });
    const alive = order.accountId === null ? null : await accountExists(q, order.accountId);
    const accountDeleted = alive === false;
    let passOwned = false;
    if (rank(order.status) < 2 && match.ok && !accountDeleted && order.internal !== 'erased') {
      const view = await deps.passes.view({ accountId: alive === true ? order.accountId : null, device: order.deviceId ?? '' });
      passOwned = view.hasPass || (order.email !== null && (await deps.passes.passOwnedByEmail(order.email)));
    }
    const out = await deps.payments.transition(order.id, { type: 'checkout.completed', mismatch: !match.ok, passOwned, accountDeleted }, (row) => ({
      paidAt: p.createdAt,
      ...(p.customerEmail !== undefined ? { providerEmail: p.customerEmail.toLowerCase() } : {}),
      ...(p.transactionId !== undefined ? { creemTransactionId: p.transactionId } : {}),
      ...(p.providerOrderId !== undefined ? { creemOrderId: p.providerOrderId } : {}),
      ...(p.customerId !== undefined ? { creemCustomerId: p.customerId } : {}),
      ...(p.checkoutId !== undefined && row.creemCheckoutId === null ? { creemCheckoutId: p.checkoutId } : {}),
      ...((p.amountPaid ?? p.amount) !== undefined ? { paidAmountCents: p.amountPaid ?? p.amount } : {}),
      ...(p.currency !== undefined ? { paidCurrency: p.currency } : {}),
      ...(p.productId !== undefined ? { paidProductId: p.productId } : {}),
    }));
    // The status moved under the conditional write (or the row vanished): run again from the inbox.
    if (out === null || 'refuse' in out) throw new Error('payments: order moved during checkout.completed');
    runEffects(out.row, out.effects);
    if (!match.ok) deps.log.warn({ event: 'payment-mismatch', orderId: order.id, reason: match.reason });
    const row = out.row;
    if (row.status === 'paid' && row.internal === null) {
      await grant(row, alive === true);
      if (out.changed) metric('payments.checkouts', 'paid');
    } else if (out.changed && row.internal === 'refundNeeded') {
      metric('payments.checkouts', `refund-needed:${row.refundReason ?? 'unknown'}`);
    }
  }

  /** The grant of a paid order (idempotent by `grantRef`); a `pass-owned` answer flags the order for a refund. */
  async function grant(row: OrderRow, accountAlive: boolean): Promise<void> {
    let holder: PassHolder;
    if (row.accountId !== null && accountAlive) holder = { account: row.accountId };
    else if (row.deviceId !== null && row.email !== null) holder = { device: row.deviceId, paymentEmail: row.email };
    else throw new Error('payments: paid order without a holder');
    const res = await deps.passes.grantPass({ holder, source: 'purchase', grantRef: grantRefOf(row.id), issuedAt: row.paidAt ?? deps.now() });
    if (res.kind === 'pass-owned') {
      await deps.payments.flagRefund(row.id, 'pass-owned');
      metric('payments.checkouts', 'refund-needed:pass-owned');
    }
  }

  async function run(db: RightsDb, row: InboxRow): Promise<ProcessOutcome> {
    const now = deps.now();
    if (!HANDLED.has(row.eventType)) {
      await inbox.settle(db, row.id, 'ignored', now);
      metric('payments.webhooks', 'ignored');
      return 'ignored';
    }
    const p = row.projection;
    const order = await findOrder(db, p);
    if (order === null) {
      await inbox.settle(db, row.id, 'unmatched', now);
      deps.alarm.raise({ level: 'page', source: 'payments', code: 'payments/unknown-order', details: { eventId: p.eventId } });
      metric('payments.webhooks', 'unmatched');
      return 'unmatched';
    }
    await completed(db, order, p);
    await inbox.settle(db, row.id, 'processed', deps.now(), order.id);
    metric('payments.webhooks', 'processed');
    return 'processed';
  }

  return {
    async process(inboxId) {
      const db = await deps.db();
      const seen = await inbox.byId(db, inboxId);
      if (seen === null || seen.state !== 'received') return 'gone';
      if (DEFERRED_EVENT_TYPES.has(seen.eventType)) return 'deferred';
      const row = await inbox.claim(db, inboxId);
      if (row === null) return 'gone';
      return run(db, row);
    },
  };
}

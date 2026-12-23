/**
 * The Creem event processor (SPEC-17 [П-3], [П-4], [А5]…[А7], [А16]; AC-16…AC-19, AC-25, AC-27, EC-2, EC-3, EC-5, EC-9,
 * EC-10), ring 3. Runs one `received` inbox row: inline after the webhook commit, and again from the `inbox-retry`
 * job until it settles.
 * - Other event types → `ignored` (AC-25).
 * - The order: by `request_id`, else `metadata.orderId`, else (refund/dispute) the transaction id; none →
 *   `unmatched` + `payments/unknown-order` (AC-19).
 * - `checkout.completed`: match ([W10]), account gone, pass already owned → the order state machine under the row
 *   lock (paid fields patched in the same write, `paidAt` = the event instant, [А5]); AFTER commit the grant
 *   (idempotent by `creem:<orderId>`), so a crash between the two is healed by the retry. A grant refused as
 *   `pass-owned` (two tabs, a race) flags the order `refundNeeded`. A newly granted paid order gets the
 *   `passPurchaseConsent` mail (once, never blocking, W54); a newly flagged `refundNeeded` order gets its auto-refund
 *   call and the `passRefundAuto` mail (W19, W21) — a crash before those is healed by the `refund-retry` job.
 * - `refund.created` / `dispute.created` (W20; AC-31, AC-32, EC-4, EC-7, EC-14): the order becomes `refunded`
 *   (`refunded_at` = the event instant, reason `merchant` unless set, `dispute` for a dispute) under the row lock; AFTER
 *   commit the purchase pass of `creem:<orderId>` is revoked (also when attached to an account: the grant ref does not
 *   change on attach) and, for a dispute, `payments/dispute` is raised. A refund of an order never paid (`pending`,
 *   `cancelled`, …) is `refunded` with nothing to revoke ([А6]).
 * - A throw leaves the row `received` (the retry job runs it again); the row is `processed` only after the effects.
 * - An order erased with its subject (W31): the event's customer email / id are not copied onto the row and are wiped
 *   from the stored projection after settling (AC-46).
 * SPEC-26: a gift order (a `gifts` row) is never granted to the buyer and skips the buyer's `pass-owned` check; once
 * paid the gift becomes `ready` (the buyer's letter is the consent mail's gift variant). A refund or dispute marks the
 * gift refunded: revoked when not yet activated, else the recipient's pass goes with the existing revoke effect.
 * SPEC-27: a `tier: 'streamer'` order is a duplicate only for an account that is a streamer by ANOTHER grant (a plain pass
 * is no reason to refund it). Paid → the tier, then a pass when the account has none. A refund or dispute takes the tier
 * and this order's pass; an active streamer whose other pass was just revoked gets one under its own grant ([С3]).
 * Emails are never logged.
 */
import type { GiftsService } from '../gifts/service';
import { grantRefOf } from '../domain/payments/grantRef';
import type { OrderEffect } from '../domain/payments/order';
import { rank } from '../domain/payments/order';
import { matchPayment } from '../domain/payments/match';
import type { GrantResult, PassHolder, PassSource, RevokeResult } from '../rights/passes';
import type { RightsDb, RightsQuery } from '../rights/ports';
import type { ConsentMail } from './consentMail';
import { publishOrderChanged, type OrderEventsPort } from './events';
import { inboxStore, type EventProjection, type InboxRow, type InboxStore } from './inbox';
import type { MetaCapi } from './metaCapi';
import type { Refunds } from './refunds';
import { wipeEventSubjectData } from './subjectData';
import type { StreamersService } from '../streamers/service';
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
    revokePass(grantRef: string): Promise<RevokeResult>;
  };
  refunds: Pick<Refunds, 'requestAutoRefund'>;
  consentMail: ConsentMail;
  /** `payments.order-changed` after commit (SPEC-19 W11); absent = not published. */
  events?: OrderEventsPort;
  alarm: { raise(a: { level: 'page' | 'log'; source: string; code: string; details?: Record<string, unknown> }): void };
  log: { info(fields: Record<string, unknown>): void; warn(fields: Record<string, unknown>): void };
  inbox?: InboxStore;
  orders?: OrdersStore;
  /** SPEC-26 gift orders; absent → no order is a gift. */
  gifts?: Pick<GiftsService, 'byOrder' | 'markReady' | 'markRefunded'>;
  /** SPEC-27; absent → a streamer order throws (stays `received`) and nothing is healed. */
  streamers?: Pick<StreamersService, 'isStreamer' | 'activatePurchase' | 'refund' | 'ensurePass'>;
  /** Meta Conversions API `Purchase` (2026-12-21): fire-and-forget on a newly paid order; absent → nothing sent. */
  marketing?: Pick<MetaCapi, 'onPaid'>;
}

/** What one run did: the final inbox state or `gone` (not `received` any more). */
export type ProcessOutcome = 'processed' | 'ignored' | 'unmatched' | 'gone';

const HANDLED: ReadonlySet<string> = new Set(['checkout.completed', 'refund.created', 'dispute.created']);

export { grantRefOf };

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

  /** Revokes the order's pass; the account that held it stays with a pass while it is an active streamer (SPEC-27 [С3]). */
  async function revokeOrderPass(orderId: string): Promise<void> {
    const { pass } = await deps.passes.revokePass(grantRefOf(orderId));
    if (pass !== null && pass.attachedUserId !== null) await deps.streamers?.ensurePass(pass.attachedUserId);
  }

  /** After commit: alarms, the revoke of the order's pass, the auto-refund call (+ its mail). */
  async function runEffects(order: OrderRow, effects: readonly OrderEffect[]): Promise<void> {
    for (const e of effects) {
      if (e.kind === 'alarm') deps.alarm.raise({ level: 'page', source: 'payments', code: e.code, details: { orderId: order.id } });
      else if (e.kind === 'revoke') await revokeOrderPass(order.id);
      else if (e.kind === 'autoRefund') await deps.refunds.requestAutoRefund(order.id);
    }
  }

  /** Never awaited and never throws: ad measurement must not delay or break the webhook or the pass. */
  function reportPurchase(row: OrderRow): void {
    try {
      void deps.marketing?.onPaid(row);
    } catch {
      /* a synchronous throw of the port is ignored too */
    }
  }

  async function completed(q: RightsDb, order: OrderRow, p: EventProjection): Promise<OrderRow> {
    const match = matchPayment({ productId: order.creemProductId, priceCents: order.priceCents, currency: order.currency }, { productId: p.productId, amount: p.amount, currency: p.currency });
    const alive = order.accountId === null ? null : await accountExists(q, order.accountId);
    const accountDeleted = alive === false;
    const gift = deps.gifts === undefined ? null : await deps.gifts.byOrder(order.id);
    let passOwned = false;
    if (gift === null && rank(order.status) < 2 && match.ok && !accountDeleted && order.internal !== 'erased') {
      if (order.tier === 'streamer') {
        passOwned = order.accountId !== null && (await streamersPort().isStreamer(order.accountId, grantRefOf(order.id)));
      } else {
        const view = await deps.passes.view({ accountId: alive === true ? order.accountId : null, device: order.deviceId ?? '' });
        passOwned = view.hasPass || (order.email !== null && (await deps.passes.passOwnedByEmail(order.email)));
      }
    }
    const out = await deps.payments.transition(order.id, { type: 'checkout.completed', mismatch: !match.ok, passOwned, accountDeleted }, (row) => ({
      paidAt: p.createdAt,
      // An erased subject's order (AC-46) never stores the payer's email or Creem customer id again. `row` is the
      // locked row: an erasure between `findOrder` and this lock is seen here (S17-05).
      ...(p.customerEmail !== undefined && row.erasedAt === null ? { providerEmail: p.customerEmail.toLowerCase() } : {}),
      ...(p.transactionId !== undefined ? { creemTransactionId: p.transactionId } : {}),
      ...(p.providerOrderId !== undefined ? { creemOrderId: p.providerOrderId } : {}),
      ...(p.customerId !== undefined && row.erasedAt === null ? { creemCustomerId: p.customerId } : {}),
      ...(p.checkoutId !== undefined && row.creemCheckoutId === null ? { creemCheckoutId: p.checkoutId } : {}),
      ...((p.amountPaid ?? p.amount) !== undefined ? { paidAmountCents: p.amountPaid ?? p.amount } : {}),
      ...(p.currency !== undefined ? { paidCurrency: p.currency } : {}),
      ...(p.productId !== undefined ? { paidProductId: p.productId } : {}),
    }));
    // The status moved under the conditional write (or the row vanished): run again from the inbox.
    if (out === null || 'refuse' in out) throw new Error('payments: order moved during checkout.completed');
    await runEffects(out.row, out.effects);
    if (!match.ok) deps.log.warn({ event: 'payment-mismatch', orderId: order.id, reason: match.reason });
    const row = out.row;
    if (row.status === 'paid' && row.internal === null && gift !== null && deps.gifts !== undefined) {
      // SPEC-26 AC-3: no pass for the buyer; the link starts working. The letter is the gift variant of the consent mail.
      const ready = await deps.gifts.markReady(row.id, row.paidAt ?? deps.now());
      if (out.changed || ready) metric('payments.checkouts', 'paid-gift');
      if (out.changed) reportPurchase(row);
      await deps.consentMail.send(row.id);
    } else if (row.status === 'paid' && row.internal === null) {
      const granted = row.tier === 'streamer' ? await grantStreamer(q, row, alive === true) : await grant(row, alive === true);
      if (out.changed) metric('payments.checkouts', row.tier === 'streamer' ? 'paid-streamer' : 'paid');
      // SPEC-19 W11: once per order — on the committed transition, or on the grant that heals a crash after it.
      if (granted.ok && (out.changed || granted.created)) await publishOrderChanged(deps.events, deps.log, row, 'paid');
      if (granted.ok && out.changed) reportPurchase(row);
      // W54: after the grant commit; never blocks it (a failure is retried by the `consent-mail-retry` job).
      if (granted.ok) await deps.consentMail.send(row.id);
    } else if (out.changed && row.internal === 'refundNeeded') {
      metric('payments.checkouts', `refund-needed:${row.refundReason ?? 'unknown'}`);
    }
    return row;
  }

  /**
   * The grant of a paid order (idempotent by `grantRef`); a `pass-owned` answer flags the order for a refund.
   * `ok` = the pass is active; `created` = this call inserted it.
   */
  async function grant(row: OrderRow, accountAlive: boolean): Promise<{ ok: boolean; created: boolean }> {
    let holder: PassHolder;
    if (row.accountId !== null && accountAlive) holder = { account: row.accountId };
    else if (row.deviceId !== null && row.email !== null) holder = { device: row.deviceId, paymentEmail: row.email };
    else throw new Error('payments: paid order without a holder');
    const res = await deps.passes.grantPass({ holder, source: 'purchase', grantRef: grantRefOf(row.id), issuedAt: row.paidAt ?? deps.now() });
    if (res.kind === 'pass-owned') {
      if (await deps.payments.flagRefund(row.id, 'pass-owned')) {
        metric('payments.checkouts', 'refund-needed:pass-owned');
        await deps.refunds.requestAutoRefund(row.id);
      }
      return { ok: false, created: false };
    }
    // A pass revoked earlier (a refund before a late retry) stays revoked: `grantPass` returns it unchanged.
    return { ok: res.pass.revokedAt === null, created: res.created };
  }

  const streamersPort = (): NonNullable<ProcessorDeps['streamers']> => {
    if (deps.streamers === undefined) throw new Error('payments: a streamer order without the streamers port');
    return deps.streamers;
  };

  /** SPEC-27 AC-1: the tier and (when the account has none) the pass, idempotent by `grantRef`; a second grant of a streamer is refunded. */
  async function grantStreamer(q: RightsDb, row: OrderRow, accountAlive: boolean): Promise<{ ok: boolean; created: boolean }> {
    if (row.accountId === null || !accountAlive) throw new Error('payments: paid streamer order without an account');
    const grantRef = grantRefOf(row.id);
    const outcome = await streamersPort().activatePurchase({ accountId: row.accountId, grantRef, at: row.paidAt ?? deps.now() });
    if (outcome === 'owned') {
      if (await deps.payments.flagRefund(row.id, 'pass-owned')) {
        metric('payments.checkouts', 'refund-needed:pass-owned');
        await deps.refunds.requestAutoRefund(row.id);
      }
      return { ok: false, created: false };
    }
    // A refund that raced the activation found no tier to take: it is taken here.
    if ((await orders.byId(q, row.id))?.status === 'refunded') {
      await streamersPort().refund(grantRef);
      await revokeOrderPass(row.id);
      return { ok: false, created: false };
    }
    return { ok: outcome !== 'revoked', created: outcome === 'activated' };
  }

  /** `refund.created` / `dispute.created` (W20): `refunded` under the row lock, then revoke / alarm after commit. */
  async function refundedOrDisputed(order: OrderRow, p: EventProjection): Promise<OrderRow> {
    const type = p.eventType === 'dispute.created' ? 'dispute.created' : 'refund.created';
    const out = await deps.payments.transition(order.id, { type }, (row) => ({
      refundedAt: row.refundedAt ?? p.createdAt,
      ...(p.transactionId !== undefined && row.creemTransactionId === null ? { creemTransactionId: p.transactionId } : {}),
    }));
    if (out === null || 'refuse' in out) throw new Error(`payments: order moved during ${type}`);
    // SPEC-26 AC-11: before the revoke, so a claim racing it sees the refund after its grant and revokes its own pass;
    // the gift link stops, or (once activated) the revoke below takes the recipient's pass.
    if (out.row.status === 'refunded' && deps.gifts !== undefined) await deps.gifts.markRefunded(out.row.id, out.row.refundedAt ?? p.createdAt);
    // SPEC-27: the tier first, so the revoke below does not give the refunded account a new pass.
    if (out.row.status === 'refunded' && out.row.tier === 'streamer') await streamersPort().refund(grantRefOf(out.row.id));
    await runEffects(out.row, out.effects);
    // Healing a crash after the commit: the pass of a refunded order is revoked again (idempotent).
    if (!out.changed && out.row.status === 'refunded') await revokeOrderPass(out.row.id);
    if (out.changed) metric('payments.refunds', type === 'dispute.created' ? 'disputed' : 'refunded');
    if (out.changed && out.row.status === 'refunded') await publishOrderChanged(deps.events, deps.log, out.row, 'refunded');
    return out.row;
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
    const after = p.eventType === 'checkout.completed' ? await completed(db, order, p) : await refundedOrDisputed(order, p);
    await inbox.settle(db, row.id, 'processed', deps.now(), order.id);
    // The row as committed under the lock, not the earlier unlocked read (S17-05).
    if (after.erasedAt !== null) await wipeEventSubjectData(db, [order.id]);
    metric('payments.webhooks', 'processed');
    return 'processed';
  }

  return {
    async process(inboxId) {
      const db = await deps.db();
      const seen = await inbox.byId(db, inboxId);
      if (seen === null || seen.state !== 'received') return 'gone';
      const row = await inbox.claim(db, inboxId);
      if (row === null) return 'gone';
      return run(db, row);
    },
  };
}

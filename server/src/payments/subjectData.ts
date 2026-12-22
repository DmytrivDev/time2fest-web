/**
 * Subject data of orders (SPEC-17 W31; AC-46, AC-22, EC-16, К5, [А24]): the row `orders` of `registries/subjectData.ts`.
 * Like the rights rows, the handler holds no deps: `createOrdersSubjectData(db, now)` takes getters and the registry
 * wires them to the auth scope (`requireSubjectDataDeps`), so callers run the registry through `runSubjectDataInScope`.
 * The subject's orders = `subject = id` or `account_id = id` (a guest's orders get the account id on the merge).
 * - export: `{id, status (wire), product, price, createdAt, paidAt, consent}` per order (no email, no Creem ids);
 * - erase (= anonymise; accounting keeps the rows 3 years): one transaction under row locks — the state of each row
 *   is the state machine's `erase` event (`applyEvent`, A17-02):
 *   `open`/`pending` → `cancelled`; every order that is not paid/refunded gets `internal = 'erased'` (a later
 *   `checkout.completed` then auto-refunds as `account-deleted` instead of granting, [А24]); on every row `email`,
 *   `provider_email`, `device_id`, `account_id`, `creem_customer_id` → null, `subject` → `erased:<uuid>` (one per row),
 *   `return_path` → `/`, `erased_at` set; amounts, dates, states, Creem checkout/transaction/order ids stay.
 *   The customer email and id inside `payment_events.projection` of those orders are wiped too.
 * Late events of an erased order never store the email again: the processor skips them and calls
 * `wipeEventSubjectData` after settling (`process.ts`). With the email gone, such an auto-refund sends no `passRefundAuto`
 * mail (no address left; Creem as merchant of record still mails its own refund receipt).
 */
import type { OrderStatus } from '@time2fest/contracts';
import { applyEvent, wireStatus, type OrderInternal, type RefundReason } from '../domain/payments/order';
import type { SubjectDataHandler } from '../platform/subjectData';
import type { RightsDb, RightsQuery } from '../rights/ports';

export const ORDERS_CAPABILITY = 'orders';
/** Accounting retention of anonymised orders (К5). */
export const ORDERS_RETENTION = '3 years';

export interface OrderSubjectExport {
  id: string;
  status: OrderStatus;
  product: 'pass';
  /** SPEC-27: present on a Streamer Pass order. */
  tier?: 'streamer';
  price: { amount: number; currency: string };
  createdAt: number;
  paidAt: number | null;
  consent: { age18At: number; immediateSupplyAt: number; textVersion: string };
}

const num = (v: unknown): number => Number(v);
const OF_SUBJECT = `(subject = $1 OR account_id::text = $1)`;

async function exportOf(db: RightsQuery, subjectId: string): Promise<OrderSubjectExport[]> {
  const res = await db.query<{
    id: string;
    status: OrderStatus;
    tier: 'streamer' | null;
    internal: OrderInternal | null;
    price_cents: number;
    currency: string;
    created_at: string;
    paid_at: string | null;
    consent_age18_at: string;
    consent_supply_at: string;
    consent_text_version: string;
  }>(
    `SELECT id::text AS id, status, tier, internal, price_cents, currency, created_at, paid_at, consent_age18_at, consent_supply_at, consent_text_version
       FROM orders WHERE ${OF_SUBJECT} ORDER BY created_at, id`,
    [subjectId],
  );
  return res.rows.map((r) => ({
    id: r.id,
    status: wireStatus({ status: r.status, internal: r.internal }),
    product: 'pass',
    ...(r.tier === 'streamer' ? { tier: r.tier } : {}),
    price: { amount: num(r.price_cents), currency: r.currency },
    createdAt: num(r.created_at),
    paidAt: r.paid_at === null ? null : num(r.paid_at),
    consent: { age18At: num(r.consent_age18_at), immediateSupplyAt: num(r.consent_supply_at), textVersion: r.consent_text_version },
  }));
}

/** Removes the customer email and id from the stored projections of `orderIds` (by settled order id or by the order id the event carried). */
export async function wipeEventSubjectData(q: RightsQuery, orderIds: readonly string[]): Promise<number> {
  if (orderIds.length === 0) return 0;
  const res = await q.query(
    `UPDATE payment_events SET projection = projection - 'customerEmail' - 'customerId'
      WHERE (order_id = ANY($1::uuid[]) OR projection->>'requestId' = ANY($2::text[]) OR projection->>'metadataOrderId' = ANY($2::text[]))
        AND (projection ? 'customerEmail' OR projection ? 'customerId')`,
    [orderIds, orderIds],
  );
  return res.rowCount ?? 0;
}

async function eraseOf(db: RightsDb, subjectId: string, now: number): Promise<{ orders: number; cancelled: number; events: number }> {
  return db.tx(async (q) => {
    const locked = await q.query<{ id: string; status: OrderStatus; internal: OrderInternal | null; refund_reason: RefundReason | null }>(
      `SELECT id::text AS id, status, internal, refund_reason FROM orders WHERE ${OF_SUBJECT} ORDER BY id FOR UPDATE`,
      [subjectId],
    );
    const ids = locked.rows.map((r) => r.id);
    if (ids.length === 0) return { orders: 0, cancelled: 0, events: 0 };
    let cancelled = 0;
    for (const row of locked.rows) {
      const r = applyEvent({ status: row.status, internal: row.internal, refundReason: row.refund_reason }, { type: 'erase' });
      const next = r.ok ? r.next : { status: row.status, internal: row.internal };
      if (next.status === 'cancelled' && row.status !== 'cancelled') cancelled += 1;
      // One pseudonym per row: a guest's order and its account's order may share a client id (merged subjects), so a
      // shared pseudonym could break the (subject, client_id) uniqueness.
      await q.query(
        `UPDATE orders SET status = $2, internal = $3,
           email = NULL, provider_email = NULL, device_id = NULL, account_id = NULL, creem_customer_id = NULL,
           subject = 'erased:' || gen_random_uuid()::text, return_path = '/', erased_at = $4, updated_at = $4
         WHERE id = $1::uuid`,
        [row.id, next.status, next.internal, now],
      );
    }
    // Meta Conversions API consent rows (browser ids, user agent) go with the subject.
    await q.query(`DELETE FROM order_marketing WHERE order_id = ANY($1::uuid[])`, [ids]);
    const events = await wipeEventSubjectData(q, ids);
    return { orders: ids.length, cancelled, events };
  });
}

/** The registry row `orders` over `db` and the server clock `now` (both read per call from the caller's scope). */
export function createOrdersSubjectData(db: () => Promise<RightsDb>, now: () => number): SubjectDataHandler {
  return {
    capability: ORDERS_CAPABILITY,
    async export(subjectId) {
      return exportOf(await db(), subjectId);
    },
    async erase(subjectId) {
      return eraseOf(await db(), subjectId, now());
    },
    async anonymise(subjectId) {
      return eraseOf(await db(), subjectId, now());
    },
  };
}

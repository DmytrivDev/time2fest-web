/**
 * Orders storage (SPEC-17 [П-2], [П-3]; W11), ring 3 — raw SQL over the rights pool (the `orders` table of the
 * `spec17_payments` migration). Every state write is conditional on the previous status (`WHERE status = $prev`)
 * and, inside a transaction, follows `lockForUpdate`. Emails are never logged.
 */
import type { OrderStatus } from '@time2fest/contracts';
import type { OrderInternal, RefundReason } from '../domain/payments/order';
import type { OrderLocale } from '../domain/payments/consent';
import type { RightsQuery } from '../rights/ports';

export interface OrderRow {
  id: string;
  clientId: string;
  subject: string;
  accountId: string | null;
  deviceId: string | null;
  email: string | null;
  productKey: 'pass';
  /** SPEC-27: a Streamer Pass order; `null` = the plain pass. */
  tier: 'streamer' | null;
  creemProductId: string;
  priceCents: number;
  currency: 'USD';
  priceVersion: number;
  status: OrderStatus;
  internal: OrderInternal | null;
  refundReason: RefundReason | null;
  creemCheckoutId: string | null;
  creemTransactionId: string | null;
  creemOrderId: string | null;
  creemCustomerId: string | null;
  providerEmail: string | null;
  paidAmountCents: number | null;
  paidCurrency: string | null;
  paidProductId: string | null;
  consentAge18At: number;
  consentSupplyAt: number;
  consentTextVersion: string;
  locale: OrderLocale;
  returnPath: string;
  pendingSince: number | null;
  paidAt: number | null;
  refundedAt: number | null;
  refundDueSince: number | null;
  refundAttempts: number;
  /** `passRefundAuto` sent (AC-48). */
  refundMailAt: number | null;
  /** `payments/refund-overdue` raised; the refund job stops (AC-23). */
  refundOverdueAt: number | null;
  /** `passPurchaseConsent` sent (AC-63). */
  consentMailAt: number | null;
  /** The first failed consent-mail send: the start of the 24 h retry window. */
  consentMailDueSince: number | null;
  /** The consent mail was given up after 24 h (`payments/consent-mail-failed` raised). */
  consentMailFailedAt: number | null;
  createdAt: number;
  updatedAt: number;
  erasedAt: number | null;
}

/** Columns ↔ fields (snake_case in SQL). */
const COLUMNS: Record<keyof OrderRow, string> = {
  id: 'id',
  clientId: 'client_id',
  subject: 'subject',
  accountId: 'account_id',
  deviceId: 'device_id',
  email: 'email',
  productKey: 'product_key',
  tier: 'tier',
  creemProductId: 'creem_product_id',
  priceCents: 'price_cents',
  currency: 'currency',
  priceVersion: 'price_version',
  status: 'status',
  internal: 'internal',
  refundReason: 'refund_reason',
  creemCheckoutId: 'creem_checkout_id',
  creemTransactionId: 'creem_transaction_id',
  creemOrderId: 'creem_order_id',
  creemCustomerId: 'creem_customer_id',
  providerEmail: 'provider_email',
  paidAmountCents: 'paid_amount_cents',
  paidCurrency: 'paid_currency',
  paidProductId: 'paid_product_id',
  consentAge18At: 'consent_age18_at',
  consentSupplyAt: 'consent_supply_at',
  consentTextVersion: 'consent_text_version',
  locale: 'locale',
  returnPath: 'return_path',
  pendingSince: 'pending_since',
  paidAt: 'paid_at',
  refundedAt: 'refunded_at',
  refundDueSince: 'refund_due_since',
  refundAttempts: 'refund_attempts',
  refundMailAt: 'refund_mail_at',
  refundOverdueAt: 'refund_overdue_at',
  consentMailAt: 'consent_mail_at',
  consentMailDueSince: 'consent_mail_due_since',
  consentMailFailedAt: 'consent_mail_failed_at',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  erasedAt: 'erased_at',
};
const FIELDS = Object.keys(COLUMNS) as (keyof OrderRow)[];
const BIGINTS = new Set<keyof OrderRow>(['consentAge18At', 'consentSupplyAt', 'pendingSince', 'paidAt', 'refundedAt', 'refundDueSince', 'refundMailAt', 'refundOverdueAt', 'consentMailAt', 'consentMailDueSince', 'consentMailFailedAt', 'createdAt', 'updatedAt', 'erasedAt']);
/** `account_id` is uuid: compared and returned as text. */
const SELECT = FIELDS.map((f) => (f === 'accountId' ? `account_id::text AS "accountId"` : `${COLUMNS[f]} AS "${f}"`)).join(', ');

function rowOf(raw: Record<string, unknown>): OrderRow {
  const out: Record<string, unknown> = {};
  for (const f of FIELDS) {
    const v = raw[f];
    out[f] = BIGINTS.has(f) && v !== null && v !== undefined ? Number(v) : (v ?? null);
  }
  return out as unknown as OrderRow;
}

/** A new order: everything the start knows before the Creem session. */
export type NewOrder = Pick<
  OrderRow,
  | 'id'
  | 'clientId'
  | 'subject'
  | 'accountId'
  | 'deviceId'
  | 'email'
  | 'tier'
  | 'creemProductId'
  | 'priceCents'
  | 'priceVersion'
  | 'consentAge18At'
  | 'consentSupplyAt'
  | 'consentTextVersion'
  | 'locale'
  | 'returnPath'
  | 'createdAt'
>;

/** The fields a state write may change. */
export type OrderPatch = Partial<Omit<OrderRow, 'id' | 'clientId' | 'subject' | 'createdAt'>>;

/** Who asks for an order: the session subject, its account id (accounts only) and the device. */
export interface OrderViewer {
  subject: string;
  accountId: string | null;
  device: string;
}

export interface OrdersStore {
  /** Inserts an `open` order; `null` when `(subject, clientId)` already exists (a concurrent start). */
  insert(q: RightsQuery, order: NewOrder): Promise<OrderRow | null>;
  byClient(q: RightsQuery, subject: string, clientId: string): Promise<OrderRow | null>;
  byId(q: RightsQuery, id: string): Promise<OrderRow | null>;
  /** `SELECT … FOR UPDATE` — call inside a transaction. */
  lockForUpdate(q: RightsQuery, id: string): Promise<OrderRow | null>;
  /** Writes `patch` only while the status is still `prev`; `null` when it moved meanwhile. */
  update(q: RightsQuery, id: string, prev: OrderStatus, patch: OrderPatch): Promise<OrderRow | null>;
  /** `open`/`pending` orders the viewer may see, newest first (≤50). */
  openFor(q: RightsQuery, viewer: OrderViewer): Promise<OrderRow[]>;
  /** Marks every order of `fromSubject` as belonging to `accountId` (guest merge); idempotent. */
  attachToAccount(q: RightsQuery, fromSubject: string, accountId: string): Promise<number>;
  /**
   * Sets one mark column (`refundMailAt`, `consentMailAt`, …) only while it is still empty, whatever the status:
   * `true` when this call set it (the "once" of a mail or an alarm).
   */
  markOnce(q: RightsQuery, id: string, field: MarkField, value: number): Promise<boolean>;
  /** `paid` orders whose auto-refund is not done (`refundNeeded` / `refundDue`) and not given up, oldest first. */
  refundsDue(q: RightsQuery, limit: number): Promise<OrderRow[]>;
  /** `paid` granted orders whose consent mail failed and is neither sent nor given up, oldest first. */
  consentMailsDue(q: RightsQuery, limit: number): Promise<OrderRow[]>;
}

/** The mark columns `markOnce` may set. */
export type MarkField = 'refundMailAt' | 'refundOverdueAt' | 'consentMailAt' | 'consentMailDueSince' | 'consentMailFailedAt';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ordersStore: OrdersStore = {
  async insert(q, o) {
    const res = await q.query(
      `INSERT INTO orders (id, client_id, subject, account_id, device_id, email, product_key, creem_product_id, price_cents,
         currency, price_version, status, consent_age18_at, consent_supply_at, consent_text_version, locale, return_path,
         created_at, updated_at, tier)
       VALUES ($1, $2, $3, $4::uuid, $5, $6, 'pass', $7, $8, 'USD', $9, 'open', $10, $11, $12, $13, $14, $15, $15, $16)
       ON CONFLICT (subject, client_id) DO NOTHING
       RETURNING ${SELECT}`,
      [o.id, o.clientId, o.subject, o.accountId, o.deviceId, o.email, o.creemProductId, o.priceCents, o.priceVersion, o.consentAge18At, o.consentSupplyAt, o.consentTextVersion, o.locale, o.returnPath, o.createdAt, o.tier],
    );
    const raw = res.rows[0];
    return raw === undefined ? null : rowOf(raw);
  },
  async byClient(q, subject, clientId) {
    const res = await q.query(`SELECT ${SELECT} FROM orders WHERE subject = $1 AND client_id = $2`, [subject, clientId]);
    const raw = res.rows[0];
    return raw === undefined ? null : rowOf(raw);
  },
  async byId(q, id) {
    if (!UUID.test(id)) return null;
    const res = await q.query(`SELECT ${SELECT} FROM orders WHERE id = $1::uuid`, [id]);
    const raw = res.rows[0];
    return raw === undefined ? null : rowOf(raw);
  },
  async lockForUpdate(q, id) {
    if (!UUID.test(id)) return null;
    const res = await q.query(`SELECT ${SELECT} FROM orders WHERE id = $1::uuid FOR UPDATE`, [id]);
    const raw = res.rows[0];
    return raw === undefined ? null : rowOf(raw);
  },
  async update(q, id, prev, patch) {
    const keys = (Object.keys(patch) as (keyof OrderPatch)[]).filter((k) => patch[k] !== undefined);
    const sets = keys.map((k, i) => `${COLUMNS[k]} = $${i + 3}${k === 'accountId' ? '::uuid' : ''}`);
    const res = await q.query(
      `UPDATE orders SET ${sets.length > 0 ? sets.join(', ') : 'updated_at = updated_at'} WHERE id = $1::uuid AND status = $2 RETURNING ${SELECT}`,
      [id, prev, ...keys.map((k) => patch[k])],
    );
    const raw = res.rows[0];
    return raw === undefined ? null : rowOf(raw);
  },
  async openFor(q, v) {
    const res = await q.query(
      `SELECT ${SELECT} FROM orders
        WHERE status IN ('open', 'pending') AND erased_at IS NULL
          AND (subject = $1 OR (device_id = $2 AND account_id IS NULL) OR ($3::uuid IS NOT NULL AND account_id = $3::uuid))
        ORDER BY created_at DESC LIMIT 50`,
      [v.subject, v.device, v.accountId],
    );
    return res.rows.map(rowOf);
  },
  async attachToAccount(q, fromSubject, accountId) {
    const res = await q.query(`UPDATE orders SET account_id = $2::uuid WHERE subject = $1 AND account_id IS NULL`, [fromSubject, accountId]);
    return res.rowCount;
  },
  async markOnce(q, id, field, value) {
    if (!UUID.test(id)) return false;
    const col = COLUMNS[field];
    const res = await q.query(`UPDATE orders SET ${col} = $2 WHERE id = $1::uuid AND ${col} IS NULL`, [id, value]);
    return res.rowCount > 0;
  },
  async refundsDue(q, limit) {
    const res = await q.query(
      `SELECT ${SELECT} FROM orders
        WHERE status = 'paid' AND internal IN ('refundNeeded', 'refundDue') AND refund_overdue_at IS NULL
        ORDER BY updated_at LIMIT $1`,
      [limit],
    );
    return res.rows.map(rowOf);
  },
  async consentMailsDue(q, limit) {
    const res = await q.query(
      `SELECT ${SELECT} FROM orders
        WHERE consent_mail_due_since IS NOT NULL AND consent_mail_at IS NULL AND consent_mail_failed_at IS NULL
          AND status = 'paid' AND internal IS NULL
        ORDER BY consent_mail_due_since LIMIT $1`,
      [limit],
    );
    return res.rows.map(rowOf);
  },
};

/**
 * [П-12]: the order belongs to the subject that created it, its account (set at start or by the merge), its device.
 * The device alone opens only a guest order (no account): an account's order is never shown to the next person on a
 * shared browser (S17-06).
 */
export function canSee(order: OrderRow, v: OrderViewer): boolean {
  if (order.erasedAt !== null) return false;
  return order.subject === v.subject || deviceOnly(order, v) || (v.accountId !== null && order.accountId === v.accountId);
}

function deviceOnly(order: OrderRow, v: OrderViewer): boolean {
  return order.accountId === null && order.deviceId !== null && order.deviceId === v.device;
}

/** True when the viewer reaches the order only through the shared device (not its subject, not its account). */
export function seenByDeviceOnly(order: OrderRow, v: OrderViewer): boolean {
  return order.subject !== v.subject && !(v.accountId !== null && order.accountId === v.accountId) && deviceOnly(order, v);
}

/**
 * Gifts storage (SPEC-26 [Г2], [Г6], [Г7]), ring 3 — raw SQL over the rights pool (table `gifts` of the `gift_pass`
 * migration). One row per gift order (`order_id` unique). Every state write is one conditional UPDATE, so a race has
 * exactly one winner. The token, the name and the signature are never logged.
 */
import type { GiftLocale } from '@time2fest/contracts';
import type { RightsQuery } from '../rights/ports';

export interface GiftRow {
  id: string;
  orderId: string;
  token: string;
  buyerAccountId: string | null;
  recipientName: string | null;
  signature: string | null;
  locale: GiftLocale;
  siteOrigin: string;
  createdAt: number;
  paidAt: number | null;
  activatedAt: number | null;
  activatedBy: string | null;
  revokedAt: number | null;
  refundedAt: number | null;
  erasedAt: number | null;
}

export type NewGift = Pick<GiftRow, 'id' | 'orderId' | 'token' | 'buyerAccountId' | 'recipientName' | 'signature' | 'locale' | 'siteOrigin' | 'createdAt'>;

const SELECT = `id::text AS id, order_id::text AS "orderId", token, buyer_account_id::text AS "buyerAccountId",
  recipient_name AS "recipientName", signature, locale, site_origin AS "siteOrigin", created_at AS "createdAt",
  paid_at AS "paidAt", activated_at AS "activatedAt", activated_by::text AS "activatedBy", revoked_at AS "revokedAt",
  refunded_at AS "refundedAt", erased_at AS "erasedAt"`;
const BIGINTS = ['createdAt', 'paidAt', 'activatedAt', 'revokedAt', 'refundedAt', 'erasedAt'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function rowOf(raw: Record<string, unknown>): GiftRow {
  const out = { ...raw } as Record<string, unknown>;
  for (const k of BIGINTS) out[k] = raw[k] === null || raw[k] === undefined ? null : Number(raw[k]);
  return out as unknown as GiftRow;
}

const one = (rows: Record<string, unknown>[]): GiftRow | null => (rows[0] === undefined ? null : rowOf(rows[0]));

export interface GiftsStore {
  insert(q: RightsQuery, g: NewGift): Promise<GiftRow>;
  byOrder(q: RightsQuery, orderId: string): Promise<GiftRow | null>;
  byToken(q: RightsQuery, token: string): Promise<GiftRow | null>;
  /** Gifts bought by the account, newest first (≤100). */
  ofBuyer(q: RightsQuery, accountId: string): Promise<GiftRow[]>;
  /** `paid_at` once: the gift becomes `ready`. `true` when this call set it. */
  markReady(q: RightsQuery, orderId: string, paidAt: number): Promise<boolean>;
  /** Refund / dispute: `refunded_at` once; `revoked_at` too unless already activated. */
  markRefunded(q: RightsQuery, orderId: string, at: number): Promise<GiftRow | null>;
  /** The one-time claim: only a paid, not activated, not revoked gift; `null` when the condition failed. */
  claim(q: RightsQuery, id: string, accountId: string, at: number): Promise<GiftRow | null>;
  /** Undo a claim of `accountId` (its grant was refused): the link lives again. */
  release(q: RightsQuery, id: string, accountId: string): Promise<boolean>;
}

export const giftsStore: GiftsStore = {
  async insert(q, g) {
    const res = await q.query(
      `INSERT INTO gifts (id, order_id, token, buyer_account_id, recipient_name, signature, locale, site_origin, created_at)
       VALUES ($1::uuid, $2::uuid, $3, $4::uuid, $5, $6, $7, $8, $9) RETURNING ${SELECT}`,
      [g.id, g.orderId, g.token, g.buyerAccountId, g.recipientName, g.signature, g.locale, g.siteOrigin, g.createdAt],
    );
    return rowOf(res.rows[0] as Record<string, unknown>);
  },
  async byOrder(q, orderId) {
    if (!UUID.test(orderId)) return null;
    return one((await q.query(`SELECT ${SELECT} FROM gifts WHERE order_id = $1::uuid`, [orderId])).rows);
  },
  async byToken(q, token) {
    return one((await q.query(`SELECT ${SELECT} FROM gifts WHERE token = $1`, [token])).rows);
  },
  async ofBuyer(q, accountId) {
    if (!UUID.test(accountId)) return [];
    const res = await q.query(`SELECT ${SELECT} FROM gifts WHERE buyer_account_id = $1::uuid ORDER BY created_at DESC LIMIT 100`, [accountId]);
    return res.rows.map((r) => rowOf(r as Record<string, unknown>));
  },
  async markReady(q, orderId, paidAt) {
    if (!UUID.test(orderId)) return false;
    const res = await q.query(`UPDATE gifts SET paid_at = $2 WHERE order_id = $1::uuid AND paid_at IS NULL`, [orderId, paidAt]);
    return res.rowCount > 0;
  },
  async markRefunded(q, orderId, at) {
    if (!UUID.test(orderId)) return null;
    const res = await q.query(
      `UPDATE gifts SET refunded_at = COALESCE(refunded_at, $2),
              revoked_at = CASE WHEN activated_at IS NULL THEN COALESCE(revoked_at, $2) ELSE revoked_at END
        WHERE order_id = $1::uuid RETURNING ${SELECT}`,
      [orderId, at],
    );
    return one(res.rows);
  },
  async claim(q, id, accountId, at) {
    const res = await q.query(
      `UPDATE gifts SET activated_at = $3, activated_by = $2::uuid
        WHERE id = $1::uuid AND paid_at IS NOT NULL AND activated_at IS NULL AND revoked_at IS NULL RETURNING ${SELECT}`,
      [id, accountId, at],
    );
    return one(res.rows);
  },
  async release(q, id, accountId) {
    const res = await q.query(
      `UPDATE gifts SET activated_at = NULL, activated_by = NULL WHERE id = $1::uuid AND activated_by = $2::uuid AND revoked_at IS NULL`,
      [id, accountId],
    );
    return res.rowCount > 0;
  },
};

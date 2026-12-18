/**
 * Subject data of gifts (SPEC-26 [Г16]; AC-14): the row `gifts` of `registries/subjectData.ts`, wired like `orders`.
 * A gift touches two subjects: the buyer account (`buyer_account_id`) and the recipient account (`activated_by`).
 * - export: `{bought: […], received: […]}` — never the token (the link is a bearer secret, not personal data of the
 *   subject, and the export file may travel).
 * - erase / anonymise: the buyer loses the link to the gift, the recipient name and the signature (both written by the
 *   buyer); the token stays, so a paid gift can still be activated (the order row is anonymised by `orders`, kept
 *   3 years). The recipient loses `activated_by`. `erased_at` marks the buyer side.
 */
import type { SubjectDataHandler } from '../platform/subjectData';
import type { RightsDb } from '../rights/ports';
import { giftStatus } from '../domain/gifts/state';

export const GIFTS_CAPABILITY = 'gifts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

type Raw = {
  id: string;
  order_id: string;
  recipient_name: string | null;
  signature: string | null;
  created_at: string;
  paid_at: string | null;
  activated_at: string | null;
  revoked_at: string | null;
};

async function exportOf(db: RightsDb, subjectId: string) {
  if (!UUID.test(subjectId)) return { bought: [], received: [] };
  const cols = 'id::text AS id, order_id::text AS order_id, recipient_name, signature, created_at, paid_at, activated_at, revoked_at';
  const bought = await db.query<Raw>(`SELECT ${cols} FROM gifts WHERE buyer_account_id = $1::uuid ORDER BY created_at, id`, [subjectId]);
  const received = await db.query<Raw>(`SELECT ${cols} FROM gifts WHERE activated_by = $1::uuid ORDER BY activated_at, id`, [subjectId]);
  const view = (r: Raw) => ({
    id: r.id,
    orderId: r.order_id,
    status: giftStatus({ paidAt: n(r.paid_at), activatedAt: n(r.activated_at), revokedAt: n(r.revoked_at) }),
    recipientName: r.recipient_name,
    signature: r.signature,
    createdAt: n(r.created_at),
    paidAt: n(r.paid_at),
    activatedAt: n(r.activated_at),
  });
  return { bought: bought.rows.map(view), received: received.rows.map((r) => ({ ...view(r), orderId: undefined })) };
}

async function eraseOf(db: RightsDb, subjectId: string, now: number) {
  if (!UUID.test(subjectId)) return { bought: 0, received: 0 };
  return db.tx(async (q) => {
    const bought = await q.query(
      `UPDATE gifts SET buyer_account_id = NULL, recipient_name = NULL, signature = NULL, erased_at = COALESCE(erased_at, $2)
        WHERE buyer_account_id = $1::uuid`,
      [subjectId, now],
    );
    const received = await q.query(`UPDATE gifts SET activated_by = NULL WHERE activated_by = $1::uuid`, [subjectId]);
    return { bought: bought.rowCount ?? 0, received: received.rowCount ?? 0 };
  });
}

export function createGiftsSubjectData(db: () => Promise<RightsDb>, now: () => number): SubjectDataHandler {
  return {
    capability: GIFTS_CAPABILITY,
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

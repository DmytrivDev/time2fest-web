/**
 * Gift states (SPEC-26 [Г6], [Г8]), ring 1 — pure. Stored facts: `paid_at`, `activated_at`, `revoked_at`, `refunded_at`;
 * the status is derived so it can never disagree with them.
 */
import type { GiftPublicStatus, GiftStatus } from '@time2fest/contracts';

export interface GiftFacts {
  paidAt: number | null;
  activatedAt: number | null;
  revokedAt: number | null;
}

/** `pending` → `ready` → `activated` | `revoked`. Activation wins over a later revoke (the pass is revoked instead). */
export function giftStatus(g: GiftFacts): GiftStatus {
  if (g.activatedAt !== null) return 'activated';
  if (g.revokedAt !== null) return 'revoked';
  return g.paidAt !== null ? 'ready' : 'pending';
}

/** What the link holder sees; `null` = not paid (the one `not_found`). After the season a ready gift is `expired`. */
export function giftPublicStatus(g: GiftFacts, now: number, seasonEnd: number): GiftPublicStatus | null {
  const s = giftStatus(g);
  if (s === 'pending') return null;
  if (s === 'ready' && now >= seasonEnd) return 'expired';
  return s;
}

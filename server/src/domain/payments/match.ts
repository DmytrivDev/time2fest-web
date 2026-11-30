/**
 * Does a paid checkout match its order (SPEC-17 AC-17, AC-20), ring 1 — pure. Compared: the Creem product id, the
 * order amount BEFORE any discount (`order.amount`; `amount_paid` is what was charged and is only recorded) and the
 * currency (USD).
 */
export interface OrderTerms {
  productId: string;
  priceCents: number;
  currency: string;
}

export interface PaidFacts {
  productId: string | undefined;
  amount: number | undefined;
  currency: string | undefined;
}

export type MatchResult = { ok: true } | { ok: false; reason: 'product' | 'amount' | 'currency' };

export function matchPayment(order: OrderTerms, paid: PaidFacts): MatchResult {
  if (paid.productId !== order.productId) return { ok: false, reason: 'product' };
  if (typeof paid.currency !== 'string' || paid.currency.toUpperCase() !== 'USD' || order.currency !== 'USD') return { ok: false, reason: 'currency' };
  if (paid.amount !== order.priceCents) return { ok: false, reason: 'amount' };
  return { ok: true };
}

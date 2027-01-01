/**
 * Checkout wire vocabulary (SPEC-17). Types only: zod-free, re-exported from `index.ts`.
 * One product: the New Year Pass (Creem, merchant of record). No toast branch, no price in the start body (NFR-5).
 * The service interface stays in `lib/api/contracts/checkout.ts`; the schemas are in `checkout.schemas.ts`.
 */
import type { GiftStart } from './gift';
import type { Money } from './site';

/** `tier: 'streamer'` - the Streamer Pass (SPEC-27); absent - the plain New Year Pass. */
export type Product = { kind: 'pass'; tier?: 'streamer' };

/** Versions of the consent texts the server accepts (newest last). Must equal `content/prelaunch/legal/edition.json` `date`. */
export const LEGAL_TEXT_VERSIONS: readonly string[] = ['2026-11-26', '2026-12-03', '2026-12-08', '2026-12-21', '2026-12-24', '2027-01-01'];

/**
 * `ApiError.reason` values of `POST /api/checkout`. `sign-in-required` comes with code `unauthorized`
 * (no account session or the account email is not verified, SPEC-19 AC-22); the others with `conflict`/`unavailable`.
 */
export const CHECKOUT_START_REASONS = ['pass-owned', 'payments-off', 'price-changed', 'sign-in-required'] as const;
export type CheckoutStartReason = (typeof CHECKOUT_START_REASONS)[number];

/** `ApiError.reason` values of `POST /api/orders/:id/cancel`. */
export const CHECKOUT_CANCEL_REASONS = ['already-paid'] as const;
export type CheckoutCancelReason = (typeof CHECKOUT_CANCEL_REASONS)[number];

/** Both checkboxes ticked (18+ and immediate supply), with the version of the text the person saw. */
export interface CheckoutConsent {
  age18: true;
  immediateSupply: true;
  textVersion: string;
}

export interface CheckoutStartRequest {
  product: Product;
  /* No email field: the order email is the signed-in account's email (SPEC-19 AC-23). */
  /** Own-site path the person returns to (the server adds `?order=<id>`). */
  returnPath: string;
  /** Idempotency key per subject. */
  clientId: string;
  /** Price version from `site` the person saw; a mismatch gives `price-changed`. */
  priceVersion: number;
  consent: CheckoutConsent;
  /** Site language for the Creem checkout page and the receipt (anything else is stored as `en`). */
  locale?: 'uk' | 'en' | 'es' | 'fr';
  /** SPEC-26: buy the pass as a gift (no pass for the buyer; a one-time link instead). */
  gift?: GiftStart;
  /**
   * Present only when the buyer granted the "marketing" cookie category: the server may then report the purchase to
   * Meta (Conversions API). `fbp` / `fbc` are Meta's first-party browser and click ids, when set.
   */
  marketing?: CheckoutMarketing;
}

export interface CheckoutMarketing {
  fbp?: string;
  fbc?: string;
}

export const ORDER_STATUSES = ['open', 'pending', 'paid', 'declined', 'cancelled', 'expired', 'refunded'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ACCOUNT_NOTICES = ['setup'] as const;
export type AccountNotice = (typeof ACCOUNT_NOTICES)[number];

export interface Order {
  id: string;
  clientId: string;
  product: Product;
  status: OrderStatus;
  price?: Money;
  priceVersion?: number;
  pendingSince?: number;
  createdAt: number;
  updatedAt: number;
  email?: string;
  /** Owner-only hint after a paid order: the buyer is signed in but has no nick yet (SPEC-19 AC-27/AC-28). */
  accountNotice?: AccountNotice;
  /** SPEC-26: the order is a gift; its gift id. */
  gift?: { id: string };
}

export interface CheckoutSession {
  order: Order;
  /** Creem hosted checkout page (full URL). */
  checkoutUrl: string;
}

/** Event `order` on the personal channel `orders:user#<id>`. */
export interface OrderEvent {
  type: 'order';
  order: Order;
}

/** Final states: polling stops after them (`refunded` included, per the SPEC-17 contract). */
export function isFinalOrder(status: OrderStatus): boolean {
  return status === 'paid' || status === 'declined' || status === 'cancelled' || status === 'expired' || status === 'refunded';
}

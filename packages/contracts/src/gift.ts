/**
 * Gift pass wire vocabulary (SPEC-26). Types and pure helpers only: zod-free, re-exported from `index.ts`.
 * A gift is a pass order paid by a buyer for somebody else: the buyer gets a one-time link (`/gift/#<token>`), the
 * recipient signs in and activates the pass. The schemas are in `gift.schemas.ts`, the guards in `giftGuard.ts`.
 */

/** Limits of the gift texts after trimming ([Г3]). */
export const GIFT_NAME_MAX = 40;
export const GIFT_SIGNATURE_MAX = 40;

/** The token: 32 random bytes, base64url without padding (43 chars, [Г4], NFR-1). */
export const GIFT_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const isGiftToken = (x: unknown): x is string => typeof x === 'string' && GIFT_TOKEN_PATTERN.test(x);

/** What the buyer adds to the checkout start body. Both texts are optional (owner 2026-12-19): no name - a greeting
 * without a name; no signature - no «From» line anywhere. */
export interface GiftStart {
  recipientName?: string;
  signature?: string;
}

export const GIFT_STATUSES = ['pending', 'ready', 'activated', 'revoked'] as const;
export type GiftStatus = (typeof GIFT_STATUSES)[number];

export const GIFT_PUBLIC_STATUSES = ['ready', 'activated', 'revoked', 'expired'] as const;
export type GiftPublicStatus = (typeof GIFT_PUBLIC_STATUSES)[number];

export type GiftLocale = 'uk' | 'en' | 'es' | 'fr';

/** A gift as its buyer sees it (`GET /api/me/gifts`); `link` only while `ready`. */
export interface Gift {
  id: string;
  orderId: string;
  status: GiftStatus;
  recipientName?: string;
  signature?: string;
  locale: GiftLocale;
  createdAt: number;
  paidAt?: number;
  activatedAt?: number;
  /** The order was refunded (before activation the gift is `revoked`; after it the recipient's pass is off). */
  refunded: boolean;
  link?: string;
}

/** A gift as the link holder sees it (`POST /api/gifts/lookup`). */
export interface GiftPublic {
  status: GiftPublicStatus;
  recipientName?: string;
  signature?: string;
  locale: GiftLocale;
}

export interface GiftClaimResult {
  status: 'activated';
}

/** `ApiError.reason` of `POST /api/gifts/claim` (code `conflict`, or `unauthorized` for `sign-in-required`). */
export const GIFT_CLAIM_REASONS = ['pass-owned', 'gift-used', 'gift-revoked', 'gift-expired', 'sign-in-required'] as const;
export type GiftClaimReason = (typeof GIFT_CLAIM_REASONS)[number];

/** Path of the activation page under a language prefix (`''` for en, `/uk`, `/es`, `/fr`). */
export function giftLinkOf(origin: string, locale: GiftLocale, token: string): string {
  const prefix = locale === 'en' ? '' : `/${locale}`;
  return `${origin.replace(/\/+$/, '')}${prefix}/gift/#${token}`;
}

/** Zod wire schemas of the gift pass (SPEC-26). Server and tests only. */
import { z } from 'zod';
import { GIFT_NAME_MAX, GIFT_PUBLIC_STATUSES, GIFT_SIGNATURE_MAX, GIFT_STATUSES, GIFT_TOKEN_PATTERN } from './gift';

const ms = z.number().int().nonnegative();
const locale = z.enum(['uk', 'en', 'es', 'fr']);

/** The raw gift part of the start body: lengths with room for whitespace the server trims ([Г3]). */
export const giftStartSchema = z
  .object({
    recipientName: z.string().max(GIFT_NAME_MAX * 4).optional(),
    signature: z.string().max(GIFT_SIGNATURE_MAX * 4).optional(),
  })
  .strict();

export const giftSchema = z
  .object({
    id: z.string().min(1).max(64),
    orderId: z.string().min(1).max(64),
    status: z.enum(GIFT_STATUSES),
    recipientName: z.string().min(1).max(GIFT_NAME_MAX).optional(),
    signature: z.string().min(1).max(GIFT_SIGNATURE_MAX).optional(),
    locale,
    createdAt: ms,
    paidAt: ms.optional(),
    activatedAt: ms.optional(),
    refunded: z.boolean(),
    link: z.string().min(1).max(512).optional(),
  })
  .strict();
export const giftListSchema = z.array(giftSchema).max(100);

export const giftPublicSchema = z
  .object({
    status: z.enum(GIFT_PUBLIC_STATUSES),
    recipientName: z.string().min(1).max(GIFT_NAME_MAX).optional(),
    signature: z.string().min(1).max(GIFT_SIGNATURE_MAX).optional(),
    locale,
  })
  .strict();

export const giftClaimResultSchema = z.object({ status: z.literal('activated') }).strict();

/** `POST /api/gifts/lookup` and `/claim` body: the token only (never in a URL). */
export const giftTokenBody = z.object({ token: z.string().regex(GIFT_TOKEN_PATTERN) }).strict();

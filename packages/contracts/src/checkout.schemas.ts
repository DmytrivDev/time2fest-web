/** Zod wire schemas of the checkout contract (SPEC-17). Server and tests only. */
import { z } from 'zod';
import { giftStartSchema } from './gift.schemas';
import { ACCOUNT_NOTICES, LEGAL_TEXT_VERSIONS, ORDER_STATUSES } from './checkout';

const ms = z.number().int().nonnegative();
const email = z.string().min(3).max(254).regex(/^[^\s@]+@[^\s@]+$/);

export const productSchema = z.object({ kind: z.literal('pass'), tier: z.literal('streamer').optional() }).strict();

export const checkoutConsentSchema = z
  .object({
    age18: z.literal(true),
    immediateSupply: z.literal(true),
    textVersion: z.string().refine((v) => LEGAL_TEXT_VERSIONS.includes(v), { message: 'unknown text version' }),
  })
  .strict();

/** `POST /api/checkout` body: strict, no price field, no email (the account's email is used, SPEC-19 AC-23). */
/** Meta first-party ids (`fb.<n>.<ms>.<value>`), bounded; the object's presence = marketing consent. */
const metaId = z.string().max(600).regex(/^fb\.\d\.\d{10,14}\.[A-Za-z0-9_.-]+$/);
export const checkoutMarketingSchema = z.object({ fbp: metaId.optional(), fbc: metaId.optional() }).strict();

export const checkoutStartBody = z
  .object({
    product: productSchema,
    returnPath: z.string().max(512),
    clientId: z.string().min(1).max(64),
    priceVersion: z.number().int().min(1),
    consent: checkoutConsentSchema,
    locale: z.enum(['uk', 'en', 'es', 'fr']).optional(),
    gift: giftStartSchema.optional(),
    marketing: checkoutMarketingSchema.optional(),
  })
  .strict();
export type CheckoutStartBody = z.infer<typeof checkoutStartBody>;

const money = z.object({ amount: z.number().int().nonnegative(), currency: z.literal('USD') }).strict();

export const orderSchema = z
  .object({
    id: z.string().min(1).max(64),
    clientId: z.string().min(1).max(64),
    product: productSchema,
    status: z.enum(ORDER_STATUSES),
    price: money.optional(),
    priceVersion: z.number().int().min(1).optional(),
    pendingSince: ms.optional(),
    createdAt: ms,
    updatedAt: ms,
    email: email.optional(),
    accountNotice: z.enum(ACCOUNT_NOTICES).optional(),
    gift: z.object({ id: z.string().min(1).max(64) }).strict().optional(),
  })
  .strict();

export const checkoutSessionSchema = z.object({ order: orderSchema, checkoutUrl: z.string().min(1).max(2048) }).strict();
export const orderListSchema = z.array(orderSchema).max(50);
export const orderEventSchema = z.object({ type: z.literal('order'), order: orderSchema }).strict();
export const orderIdParams = z.object({ id: z.string().min(1).max(64) }).strict();
export const openOrdersQuery = z.object({ open: z.literal('1') }).strict();

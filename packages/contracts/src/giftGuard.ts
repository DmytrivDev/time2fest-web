/** Zod-free guards for the gift wire (SPEC-26); same rules as `gift.schemas.ts` (the contracts test proves they agree). */
import { GIFT_NAME_MAX, GIFT_PUBLIC_STATUSES, GIFT_SIGNATURE_MAX, GIFT_STATUSES } from './gift';

type Rec = Record<string, unknown>;
const isRec = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x);
const isMs = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0;
const isStr = (x: unknown, min: number, max: number) => typeof x === 'string' && x.length >= min && x.length <= max;
const onlyKeys = (o: Rec, keys: readonly string[]) => Object.keys(o).every((k) => keys.includes(k));
const LOCALES = ['uk', 'en', 'es', 'fr'];
const GIFT_KEYS = ['id', 'orderId', 'status', 'recipientName', 'signature', 'locale', 'createdAt', 'paidAt', 'activatedAt', 'refunded', 'link'];

export function isGift(x: unknown): boolean {
  if (!isRec(x) || !onlyKeys(x, GIFT_KEYS)) return false;
  if (!isStr(x.id, 1, 64) || !isStr(x.orderId, 1, 64)) return false;
  if (typeof x.status !== 'string' || !(GIFT_STATUSES as readonly string[]).includes(x.status)) return false;
  if (x.recipientName !== undefined && !isStr(x.recipientName, 1, GIFT_NAME_MAX)) return false;
  if (x.signature !== undefined && !isStr(x.signature, 1, GIFT_SIGNATURE_MAX)) return false;
  if (typeof x.locale !== 'string' || !LOCALES.includes(x.locale)) return false;
  if (!isMs(x.createdAt)) return false;
  if (x.paidAt !== undefined && !isMs(x.paidAt)) return false;
  if (x.activatedAt !== undefined && !isMs(x.activatedAt)) return false;
  if (typeof x.refunded !== 'boolean') return false;
  if (x.link !== undefined && !isStr(x.link, 1, 512)) return false;
  return true;
}

export function isGiftList(x: unknown): boolean {
  return Array.isArray(x) && x.length <= 100 && x.every(isGift);
}

export function isGiftPublic(x: unknown): boolean {
  if (!isRec(x) || !onlyKeys(x, ['status', 'recipientName', 'signature', 'locale'])) return false;
  if (typeof x.status !== 'string' || !(GIFT_PUBLIC_STATUSES as readonly string[]).includes(x.status)) return false;
  if (x.recipientName !== undefined && !isStr(x.recipientName, 1, GIFT_NAME_MAX)) return false;
  if (x.signature !== undefined && !isStr(x.signature, 1, GIFT_SIGNATURE_MAX)) return false;
  return typeof x.locale === 'string' && LOCALES.includes(x.locale);
}

export function isGiftClaimResult(x: unknown): boolean {
  return isRec(x) && onlyKeys(x, ['status']) && x.status === 'activated';
}

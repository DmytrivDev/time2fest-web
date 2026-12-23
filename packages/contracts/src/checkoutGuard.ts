/**
 * Zod-free, import-free guards for the checkout wire (SPEC-17). Same rules as `checkout.schemas.ts`
 * (the contracts test proves they agree).
 */
type Rec = Record<string, unknown>;

const isRec = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x);
const isMs = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0;
const isStr = (x: unknown, min: number, max: number) => typeof x === 'string' && x.length >= min && x.length <= max;
const onlyKeys = (o: Rec, keys: readonly string[]) => Object.keys(o).every((k) => keys.includes(k));
const isEmail = (x: unknown) => isStr(x, 3, 254) && /^[^\s@]+@[^\s@]+$/.test(x as string);

const STATUSES = ['open', 'pending', 'paid', 'declined', 'cancelled', 'expired', 'refunded'];
const ORDER_KEYS = ['id', 'clientId', 'product', 'status', 'price', 'priceVersion', 'pendingSince', 'createdAt', 'updatedAt', 'email', 'accountNotice', 'gift'];

export function isOrder(x: unknown): boolean {
  if (!isRec(x) || !onlyKeys(x, ORDER_KEYS)) return false;
  if (!isStr(x.id, 1, 64) || !isStr(x.clientId, 1, 64)) return false;
  if (!(isRec(x.product) && onlyKeys(x.product, ['kind', 'tier']) && x.product.kind === 'pass' && (x.product.tier === undefined || x.product.tier === 'streamer'))) return false;
  if (typeof x.status !== 'string' || !STATUSES.includes(x.status)) return false;
  const p = x.price;
  if (p !== undefined && !(isRec(p) && onlyKeys(p, ['amount', 'currency']) && isMs(p.amount) && p.currency === 'USD')) return false;
  if (x.priceVersion !== undefined && !(isMs(x.priceVersion) && x.priceVersion >= 1)) return false;
  if (x.pendingSince !== undefined && !isMs(x.pendingSince)) return false;
  if (!isMs(x.createdAt) || !isMs(x.updatedAt)) return false;
  if (x.email !== undefined && !isEmail(x.email)) return false;
  if (x.accountNotice !== undefined && x.accountNotice !== 'setup') return false;
  if (x.gift !== undefined && !(isRec(x.gift) && onlyKeys(x.gift, ['id']) && isStr(x.gift.id, 1, 64))) return false;
  return true;
}

export function isCheckoutStartResponse(x: unknown): boolean {
  return isRec(x) && onlyKeys(x, ['order', 'checkoutUrl']) && isOrder(x.order) && isStr(x.checkoutUrl, 1, 2048);
}

export function isOrderList(x: unknown): boolean {
  return Array.isArray(x) && x.length <= 50 && x.every(isOrder);
}

export function isOrderEvent(x: unknown): boolean {
  return isRec(x) && onlyKeys(x, ['type', 'order']) && x.type === 'order' && isOrder(x.order);
}

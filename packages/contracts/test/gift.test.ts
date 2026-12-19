import { describe, expect, it } from 'vitest';
import { giftLinkOf, isGift, isGiftClaimResult, isGiftList, isGiftPublic, isGiftToken, isOrder } from '../src/index';
import { checkoutStartBody, giftListSchema, giftPublicSchema, giftSchema, giftTokenBody, orderSchema } from '../src/schemas';

const TOKEN = 'A'.repeat(40) + '_-9';
const gift = { id: 'g1', orderId: 'o1', status: 'ready', signature: 'Оля', locale: 'uk', createdAt: 1, paidAt: 2, refunded: false, link: 'https://time2fest.com/uk/gift/#x' };

describe('gift contract (SPEC-26)', () => {
  it('token format', () => {
    expect(isGiftToken(TOKEN)).toBe(true);
    for (const bad of ['', 'short', TOKEN + 'a', TOKEN.slice(1) + '=', TOKEN.slice(1) + '/', 42]) expect(isGiftToken(bad)).toBe(false);
    expect(giftTokenBody.safeParse({ token: TOKEN }).success).toBe(true);
    expect(giftTokenBody.safeParse({ token: 'x' }).success).toBe(false);
  });

  it('link: en at the root, other languages prefixed, token in the fragment', () => {
    expect(giftLinkOf('https://time2fest.com/', 'en', TOKEN)).toBe(`https://time2fest.com/gift/#${TOKEN}`);
    expect(giftLinkOf('https://time2fest.com', 'uk', TOKEN)).toBe(`https://time2fest.com/uk/gift/#${TOKEN}`);
  });

  it('schemas and guards agree on gifts', () => {
    const cases: unknown[] = [gift, { ...gift, recipientName: 'Таня' }, { ...gift, status: 'nope' }, { ...gift, refunded: 'no' }, { ...gift, extra: 1 }, { ...gift, signature: '' }, (({ signature: _s, ...rest }) => rest)(gift), { ...gift, locale: 'de' }];
    for (const c of cases) expect(isGift(c)).toBe(giftSchema.safeParse(c).success);
    expect(isGiftList([gift])).toBe(giftListSchema.safeParse([gift]).success);
    const pub = { status: 'expired', signature: 'S', locale: 'en' };
    for (const c of [pub, { ...pub, status: 'pending' }, { ...pub, recipientName: 'R' }, { ...pub, token: TOKEN }]) expect(isGiftPublic(c)).toBe(giftPublicSchema.safeParse(c).success);
    expect(isGiftClaimResult({ status: 'activated' })).toBe(true);
    expect(isGiftClaimResult({ status: 'ready' })).toBe(false);
  });

  it('start body takes an optional gift; order carries an optional gift id', () => {
    const base = { product: { kind: 'pass' }, returnPath: '/pass/', clientId: 'c1', priceVersion: 1, consent: { age18: true, immediateSupply: true, textVersion: '2026-12-08' } };
    expect(checkoutStartBody.safeParse({ ...base, gift: { signature: 'Mom', recipientName: 'Ann' } }).success).toBe(true);
    // Name and signature are both optional (owner 2026-12-19).
    expect(checkoutStartBody.safeParse({ ...base, gift: { recipientName: 'Ann' } }).success).toBe(true);
    expect(checkoutStartBody.safeParse({ ...base, gift: {} }).success).toBe(true);
    expect(checkoutStartBody.safeParse({ ...base, gift: { signature: 'x', price: 1 } }).success).toBe(false);
    const order = { id: 'o', clientId: 'c', product: { kind: 'pass' }, status: 'paid', createdAt: 1, updatedAt: 2, gift: { id: 'g' } };
    expect(isOrder(order)).toBe(true);
    expect(orderSchema.safeParse(order).success).toBe(true);
    expect(isOrder({ ...order, gift: { id: '' } })).toBe(orderSchema.safeParse({ ...order, gift: { id: '' } }).success);
  });
});

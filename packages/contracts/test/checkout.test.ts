import { describe, expect, it } from 'vitest';
import { CHECKOUT_START_REASONS, LEGAL_TEXT_VERSIONS, isFinalOrder } from '../src/checkout';
import { isCheckoutStartResponse, isOrder, isOrderEvent, isOrderList } from '../src/checkoutGuard';
import { parseSession } from '../src/authGuard';
import { checkoutStartBody, checkoutSessionSchema, orderEventSchema, orderListSchema, orderSchema } from '../src/checkout.schemas';
import { sessionSchema } from '../src/auth.schemas';

const consent = { age18: true, immediateSupply: true, textVersion: LEGAL_TEXT_VERSIONS.at(-1) };
const start = { product: { kind: 'pass' }, returnPath: '/uk/pass', clientId: 'c1', priceVersion: 1, consent };
const order = { id: 'o1', clientId: 'c1', product: { kind: 'pass' }, status: 'pending', price: { amount: 700, currency: 'USD' }, priceVersion: 1, createdAt: 1, updatedAt: 2 };

describe('checkout start body', () => {
  it('accepts a pass start', () => {
    expect(checkoutStartBody.safeParse(start).success).toBe(true);
  });
  it('rejects an email field (SPEC-19 AC-23: the account email is used)', () => {
    expect(checkoutStartBody.safeParse({ ...start, email: 'a@b.co' }).success).toBe(false);
  });
  it('optional marketing (Meta ids) is accepted only in its strict shape', () => {
    const fbp = 'fb.1.1766300000000.123456789';
    expect(checkoutStartBody.safeParse({ ...start, marketing: {} }).success).toBe(true);
    expect(checkoutStartBody.safeParse({ ...start, marketing: { fbp, fbc: 'fb.1.1766300000000.IwAR0abc' } }).success).toBe(true);
    for (const bad of [{ fbp: 'x' }, { fbp, ip: '1.2.3.4' }, { fbc: 'fb.1.1.' + 'a'.repeat(700) }, true])
      expect(checkoutStartBody.safeParse({ ...start, marketing: bad }).success).toBe(false);
  });
  it('start reasons include sign-in-required (SPEC-19 AC-22)', () => {
    expect(CHECKOUT_START_REASONS).toContain('sign-in-required');
  });
  it('rejects toast, price, bad consent, unknown version', () => {
    for (const bad of [
      { ...start, product: { kind: 'toast', tier: 2, text: 'x' } },
      { ...start, price: 700 },
      { ...start, consent: { ...consent, age18: false } },
      { ...start, consent: { ...consent, immediateSupply: false } },
      { ...start, consent: { ...consent, textVersion: '1999-01-01' } },
      { ...start, consent: undefined },
      { ...start, priceVersion: undefined },
      { ...start, returnPath: 'x'.repeat(513) },
      { ...start, clientId: 'x'.repeat(65) },
      { ...start, email: 'nope' },
    ])
      expect(checkoutStartBody.safeParse(bad).success).toBe(false);
  });
});

describe('order accountNotice (SPEC-19 AC-28)', () => {
  it('accepts setup and absence only', () => {
    for (const ok of [order, { ...order, accountNotice: 'setup' }]) expect(orderSchema.safeParse(ok).success && isOrder(ok)).toBe(true);
    for (const bad of [{ ...order, accountNotice: 'sign-in' }, { ...order, accountNotice: '' }, { ...order, accountNotice: 1 }]) {
      expect(orderSchema.safeParse(bad).success).toBe(false);
      expect(isOrder(bad)).toBe(false);
    }
  });
});

describe('order wire: schema and guard agree', () => {
  it('pass order', () => {
    expect(orderSchema.safeParse(order).success).toBe(true);
    expect(isOrder(order)).toBe(true);
    expect(checkoutSessionSchema.safeParse({ order, checkoutUrl: 'https://x.test/c' }).success).toBe(true);
    expect(isCheckoutStartResponse({ order, checkoutUrl: 'https://x.test/c' })).toBe(true);
    expect(orderListSchema.safeParse([order]).success && isOrderList([order])).toBe(true);
    expect(orderEventSchema.safeParse({ type: 'order', order }).success && isOrderEvent({ type: 'order', order })).toBe(true);
  });
  it('rejects toast, gift, unknown status, extra keys', () => {
    for (const bad of [
      { ...order, product: { kind: 'toast', tier: 2, text: 'x' } },
      { ...order, gift: { pass: 'active' } },
      { ...order, toast: {} },
      { ...order, status: 'weird' },
      { ...order, extra: 1 },
    ]) {
      expect(orderSchema.safeParse(bad).success).toBe(false);
      expect(isOrder(bad)).toBe(false);
    }
  });
  it('isFinalOrder', () => {
    expect(['paid', 'declined', 'cancelled', 'expired', 'refunded'].every((s) => isFinalOrder(s as never))).toBe(true);
    expect(isFinalOrder('open') || isFinalOrder('pending')).toBe(false);
  });
});

describe('session refunded pass (AC-61)', () => {
  const s = { user: null, guestId: 'g1', hasPass: false, passOn: null, passSince: null, devicePass: null, code: null };
  it('accepts refunded with a date, rejects without', () => {
    const ok = { ...s, passRefund: { status: 'refunded', refundedAt: 5 } };
    expect(sessionSchema.safeParse(ok).success).toBe(true);
    expect(parseSession(ok)).not.toBeNull();
    for (const bad of [{ ...s, passRefund: { status: 'refunded' } }, { ...s, passRefund: { status: 'active', refundedAt: 1 } }]) {
      expect(sessionSchema.safeParse(bad).success).toBe(false);
      expect(parseSession(bad)).toBeNull();
    }
    expect(sessionSchema.safeParse(s).success && parseSession(s) !== null).toBe(true);
  });
});

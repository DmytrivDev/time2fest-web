/** SPEC-17 W10 — pure order rules: state machine [П-3] (AC-18, EC-3, EC-4, [А24]), return path (AC-8), consent (AC-6), match. */
import { LEGAL_TEXT_VERSIONS, ORDER_STATUSES, type OrderStatus } from '@time2fest/contracts';
import { describe, expect, it } from 'vitest';
import { consentRecord, orderLocale } from '../../src/domain/payments/consent';
import { matchPayment } from '../../src/domain/payments/match';
import { applyEvent, rank, wireStatus, type OrderEvent, type OrderState } from '../../src/domain/payments/order';
import { safeReturnPath } from '../../src/domain/payments/returnPath';

const st = (status: OrderStatus, over: Partial<OrderState> = {}): OrderState => ({ status, internal: null, refundReason: null, ...over });
const kinds = (r: ReturnType<typeof applyEvent>) => (r.ok ? r.effects.map((e) => e.kind) : []);

describe('rank and wire status', () => {
  it('refunded > paid > the rest', () => {
    expect(rank('refunded')).toBe(3);
    expect(rank('paid')).toBe(2);
    for (const s of ['open', 'pending', 'cancelled', 'expired', 'declined'] as const) expect(rank(s)).toBe(1);
  });
  it('an auto-refund in progress shows `paid`; erased keeps its status', () => {
    for (const internal of ['refundNeeded', 'refundRequested', 'refundDue'] as const) expect(wireStatus({ status: 'paid', internal })).toBe('paid');
    expect(wireStatus({ status: 'cancelled', internal: 'erased' })).toBe('cancelled');
    expect(wireStatus({ status: 'refunded', internal: null })).toBe('refunded');
  });
});

describe('applyEvent — every status × event', () => {
  const events: OrderEvent[] = [
    { type: 'session-created' },
    { type: 'cancel' },
    { type: 'expire' },
    { type: 'checkout.completed' },
    { type: 'refund.created' },
    { type: 'dispute.created' },
  ];
  // Expected next status (or `refuse`) per [status][event].
  const table: Record<OrderStatus, (OrderStatus | 'refuse')[]> = {
    open: ['pending', 'cancelled', 'expired', 'paid', 'refunded', 'refunded'],
    pending: ['pending', 'cancelled', 'expired', 'paid', 'refunded', 'refunded'],
    paid: ['paid', 'refuse', 'paid', 'paid', 'refunded', 'refunded'],
    declined: ['declined', 'declined', 'declined', 'paid', 'refunded', 'refunded'],
    cancelled: ['cancelled', 'cancelled', 'cancelled', 'paid', 'refunded', 'refunded'],
    expired: ['expired', 'expired', 'expired', 'paid', 'refunded', 'refunded'],
    refunded: ['refunded', 'refuse', 'refunded', 'refunded', 'refunded', 'refunded'],
  };
  for (const status of ORDER_STATUSES) {
    events.forEach((event, i) => {
      it(`${status} + ${event.type} → ${table[status][i]}`, () => {
        const r = applyEvent(st(status), event);
        if (table[status][i] === 'refuse') expect(r).toEqual({ ok: false, refuse: 'already-paid' });
        else expect(r.ok && r.next.status).toBe(table[status][i]);
      });
    });
  }

  it('a later state is never lowered (rank never drops)', () => {
    for (const status of ORDER_STATUSES)
      for (const event of events) {
        const r = applyEvent(st(status), event);
        if (r.ok) expect(rank(r.next.status)).toBeGreaterThanOrEqual(rank(status));
      }
  });

  it('completed on open/cancelled/expired grants and publishes (EC-3); a repeat on paid is a no-op', () => {
    for (const s of ['open', 'pending', 'cancelled', 'expired'] as const) expect(kinds(applyEvent(st(s), { type: 'checkout.completed' }))).toEqual(['grant', 'publish']);
    const again = applyEvent(st('paid'), { type: 'checkout.completed' });
    expect(again.ok && again.changed).toBe(false);
    expect(kinds(again)).toEqual([]);
  });

  it('completed after refunded grants nothing (EC-4 order)', () => {
    const r = applyEvent(st('refunded', { refundReason: 'merchant' }), { type: 'checkout.completed' });
    expect(r.ok && r.changed).toBe(false);
  });

  it('refund before completed → refunded without revoke (EC-4); refund of paid revokes', () => {
    expect(kinds(applyEvent(st('pending'), { type: 'refund.created' }))).toEqual(['publish']);
    const paid = applyEvent(st('paid'), { type: 'refund.created' });
    expect(kinds(paid)).toEqual(['revoke', 'publish']);
    expect(paid.ok && paid.next.refundReason).toBe('merchant');
    const auto = applyEvent(st('paid', { internal: 'refundRequested', refundReason: 'pass-owned' }), { type: 'refund.created' });
    expect(auto.ok && auto.next).toEqual({ status: 'refunded', internal: null, refundReason: 'pass-owned' });
  });

  it('erased order: completed → paid + auto-refund `account-deleted`, no grant ([А24])', () => {
    for (const s of ['open', 'pending', 'cancelled', 'expired'] as const) {
      const r = applyEvent(st(s, { internal: 'erased' }), { type: 'checkout.completed' });
      expect(r.ok && r.next).toEqual({ status: 'paid', internal: 'refundNeeded', refundReason: 'account-deleted' });
      expect(kinds(r)).toEqual(['autoRefund', 'publish']);
    }
  });

  it('mismatch / pass-owned / account deleted → paid + refundNeeded, no grant', () => {
    const m = applyEvent(st('pending'), { type: 'checkout.completed', mismatch: true });
    expect(kinds(m)).toEqual(['alarm', 'autoRefund', 'publish']);
    expect(m.ok && m.next.refundReason).toBe('mismatch');
    const o = applyEvent(st('pending'), { type: 'checkout.completed', passOwned: true });
    expect(o.ok && o.next).toEqual({ status: 'paid', internal: 'refundNeeded', refundReason: 'pass-owned' });
    const d = applyEvent(st('pending'), { type: 'checkout.completed', accountDeleted: true });
    expect(d.ok && d.next.refundReason).toBe('account-deleted');
    expect(kinds(d)).not.toContain('grant');
  });

  it('dispute: revoke + alarm; on refunded keeps a reason, sets it only when absent, alarm anyway ([А26])', () => {
    expect(kinds(applyEvent(st('paid'), { type: 'dispute.created' }))).toEqual(['revoke', 'alarm', 'publish']);
    const kept = applyEvent(st('refunded', { refundReason: 'merchant' }), { type: 'dispute.created' });
    expect(kept.ok && kept.next.refundReason).toBe('merchant');
    expect(kinds(kept)).toEqual(['alarm']);
    const set = applyEvent(st('refunded'), { type: 'dispute.created' });
    expect(set.ok && set.next.refundReason).toBe('dispute');
  });

  it('cancel of an open/pending order publishes; of a cancelled one is a no-op', () => {
    expect(kinds(applyEvent(st('pending'), { type: 'cancel' }))).toEqual(['publish']);
    const r = applyEvent(st('cancelled'), { type: 'cancel' });
    expect(r.ok && r.changed).toBe(false);
  });

  it('flag-refund (A17-02): only paid without a mark → refundNeeded with the reason; anything else unchanged', () => {
    const r = applyEvent(st('paid'), { type: 'flag-refund', reason: 'pass-owned' });
    expect(r.ok && r.next).toEqual({ status: 'paid', internal: 'refundNeeded', refundReason: 'pass-owned' });
    expect(kinds(r)).toEqual(['publish']);
    for (const status of ORDER_STATUSES.filter((x) => x !== 'paid')) {
      const o = applyEvent(st(status), { type: 'flag-refund', reason: 'merchant' });
      expect(o.ok && o.changed, status).toBe(false);
    }
    const marked = applyEvent(st('paid', { internal: 'refundDue' }), { type: 'flag-refund', reason: 'merchant' });
    expect(marked.ok && marked.changed).toBe(false);
  });

  it('erase (A17-02, [А24]) for every status: open/pending → cancelled+erased; paid/refunded unchanged; others → erased; no effects', () => {
    const expected: Record<OrderStatus, { status: OrderStatus; internal: string | null }> = {
      open: { status: 'cancelled', internal: 'erased' },
      pending: { status: 'cancelled', internal: 'erased' },
      paid: { status: 'paid', internal: null },
      declined: { status: 'declined', internal: 'erased' },
      cancelled: { status: 'cancelled', internal: 'erased' },
      expired: { status: 'expired', internal: 'erased' },
      refunded: { status: 'refunded', internal: null },
    };
    for (const status of ORDER_STATUSES) {
      const r = applyEvent(st(status), { type: 'erase' });
      expect(r.ok && { status: r.next.status, internal: r.next.internal }, status).toEqual(expected[status]);
      expect(r.ok && r.effects, status).toEqual([]);
    }
    expect(applyEvent(st('cancelled', { internal: 'erased' }), { type: 'erase' })).toMatchObject({ ok: true, changed: false });
  });
});

describe('safeReturnPath (AC-8)', () => {
  const hostile = [
    'https://evil.example/x',
    '//evil.example',
    '/\\evil.example',
    '\\\\evil.example',
    'javascript:alert(1)',
    '/pass%0aSet-Cookie:x',
    '/pass\nx',
    '/%2F%2Fevil.example',
    'pass',
    '/' + 'a'.repeat(512),
    '/%E0%A4%A',
    '',
  ];
  for (const p of hostile) it(`hostile ${JSON.stringify(p.slice(0, 40))} → /`, () => expect(safeReturnPath(p)).toBe('/'));
  for (const p of ['/', '/uk/pass', '/en/pass?from=menu#buy'])
    it(`valid ${p} kept`, () => expect(safeReturnPath(p)).toBe(p));
  it('non-string → /', () => expect(safeReturnPath(undefined)).toBe('/'));
});

describe('consent (AC-6) and locale', () => {
  const ok = { age18: true, immediateSupply: true, textVersion: LEGAL_TEXT_VERSIONS.at(-1)! };
  it('valid consent stores both instants and the version', () => {
    expect(consentRecord(ok, 42)).toEqual({ age18At: 42, supplyAt: 42, textVersion: LEGAL_TEXT_VERSIONS.at(-1)! });
  });
  for (const bad of [{ ...ok, age18: false }, { ...ok, immediateSupply: 'true' }, { ...ok, textVersion: '1999-01-01' }, { age18: true }, null, 'yes'])
    it(`refuses ${JSON.stringify(bad)}`, () => expect(consentRecord(bad, 1)).toBeNull());
  it('only the current edition; the previous one until 24 h after the newest date (S17-07)', () => {
    const v = ['2026-11-26', '2026-12-03'];
    const day = Date.parse('2026-12-03T00:00:00Z');
    const c = (textVersion: string) => ({ ...ok, textVersion });
    expect(consentRecord(c('2026-12-03'), day - 5 * 86_400_000, v)?.textVersion).toBe('2026-12-03');
    expect(consentRecord(c('2026-11-26'), day + 86_400_000 - 1, v)?.textVersion).toBe('2026-11-26');
    expect(consentRecord(c('2026-11-26'), day + 86_400_000, v)).toBeNull();
    expect(consentRecord(c('2026-12-03'), day + 90 * 86_400_000, v)?.textVersion).toBe('2026-12-03');
    expect(consentRecord(c('2026-11-19'), day - 86_400_000, ['2026-11-19', '2026-11-26', '2026-12-03'])).toBeNull();
  });
  it('locale uk/en/es/fr kept, anything else → en', () => {
    expect(['uk', 'en', 'es', 'fr'].map(orderLocale)).toEqual(['uk', 'en', 'es', 'fr']);
    expect([undefined, 'de', 'UK', 5].map(orderLocale)).toEqual(['en', 'en', 'en', 'en']);
  });
});

describe('matchPayment', () => {
  const order = { productId: 'prod_a', priceCents: 700, currency: 'USD' };
  it('matches product, pre-discount amount and USD', () => {
    expect(matchPayment(order, { productId: 'prod_a', amount: 700, currency: 'USD' })).toEqual({ ok: true });
  });
  it('flags the first difference', () => {
    expect(matchPayment(order, { productId: 'prod_b', amount: 700, currency: 'USD' })).toEqual({ ok: false, reason: 'product' });
    expect(matchPayment(order, { productId: 'prod_a', amount: 500, currency: 'USD' })).toEqual({ ok: false, reason: 'amount' });
    expect(matchPayment(order, { productId: 'prod_a', amount: 700, currency: 'EUR' })).toEqual({ ok: false, reason: 'currency' });
    expect(matchPayment(order, { productId: undefined, amount: undefined, currency: undefined }).ok).toBe(false);
  });
});

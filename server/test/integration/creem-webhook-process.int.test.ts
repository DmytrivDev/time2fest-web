/**
 * SPEC-17 W18 — the processor over the fake Creem and synthetic signed events (AC-16, AC-17, AC-19, AC-25, EC-2, EC-5,
 * EC-9, EC-10): the fake's delivery + 2 redeliveries + a manual resend (new event id) → one grant; guest holder
 * `{device, paymentEmail}` and account holder; `hasPass` in the session; `paid` visible on poll (EC-2); unknown order →
 * `unmatched` + `payments/unknown-order`; `subscription.active` → `ignored`; `metadata.orderId` fallback; `issuedAt` =
 * the event instant (EC-9); a price change during payment → the order price wins (EC-10); a mismatch → no pass.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AlarmInput } from '../../src/ports';
import { signIn, type CookieJar } from '../support/authClient';
import { testEmail } from '../support/testEmail';
import {
  completedEvent,
  fakeDeliveries,
  legacyGuestOrder,
  fakeKnobs,
  inboxRows,
  newJar,
  orderRows,
  payCheckout,
  paymentsHarness,
  postWebhook,
  refundEvent,
  resetFake,
  selectPass,
  startOrder,
  subjectOf,
  until,
  webhookForwarder,
  type PaymentsHarness,
  type StartedOrder,
} from './payments-support';

let p: PaymentsHarness;
let version = 0;
let forwarder: { url: string; close(): Promise<void> };
const subjects: string[] = [];
const orderIds: string[] = [];
const eventIds: string[] = [];
let alarms: AlarmInput[] = [];

const track = (o: StartedOrder) => {
  subjects.push(o.subject);
  orderIds.push(o.orderId);
  return o;
};
const order = async (tag: string, jar?: CookieJar) => track(await startOrder(p, version, testEmail(tag), jar));
const passOf = async (orderId: string) => (await p.pool.query('SELECT *, attached_user_id::text AS account FROM passes WHERE grant_ref = $1', [`creem:${orderId}`])).rows;
const stateOf = async (res: Response) => ((await res.json()) as { value?: { state: string } }).value?.state;
const send = async (raw: string) => {
  eventIds.push((JSON.parse(raw) as { id: string }).id);
  return postWebhook(p.h, raw);
};
const session = async (jar: CookieJar) => ((await (await p.h.call('/api/auth/get-session', { jar })).json()) as { value: { hasPass: boolean } }).value;

beforeAll(async () => {
  p = await paymentsHarness();
  version = await selectPass(p.h);
  forwarder = await webhookForwarder(p.h);
  const raise = p.h.deps.alarm.raise.bind(p.h.deps.alarm);
  vi.spyOn(p.h.deps.alarm, 'raise').mockImplementation((a) => {
    alarms.push(a);
    raise(a);
  });
}, 300_000);
beforeEach(async () => {
  alarms = [];
  await resetFake(p.fake);
});
afterAll(async () => {
  vi.restoreAllMocks();
  await forwarder.close();
  await p.pool.query('DELETE FROM payment_events WHERE provider_event_id = ANY($1::text[]) OR order_id = ANY($2::uuid[])', [eventIds, orderIds]);
  await p.pool.query('DELETE FROM passes WHERE grant_ref = ANY($1::text[])', [orderIds.map((id) => `creem:${id}`)]);
  await p.pool.query('DELETE FROM orders WHERE subject = ANY($1::text[])', [subjects]);
  await p.close();
});

describe('creem webhook processing', { timeout: 120_000 }, () => {
  it('fake delivery + 2 redeliveries + a manual resend → one grant to the (legacy) guest holder; paid on poll (AC-16, AC-17, EC-2, EC-5)', async () => {
    await fakeKnobs(p.fake, { webhookUrl: forwarder.url });
    const o = track(await legacyGuestOrder(p, version, testEmail('pr-dup')));
    expect((await payCheckout(p.fake, o.checkoutId)).ok).toBe(true);
    const first = await until(async () => (await fakeDeliveries(p.fake)).find((d) => d.eventType === 'checkout.completed'), 10_000);
    expect(first?.status).toBe(200);
    const eventId = first!.eventId;
    eventIds.push(eventId);

    // EC-2: the buyer's poll sees `paid`.
    const polled = await p.h.call(`/api/orders/${o.orderId}`, { jar: o.jar });
    expect(((await polled.json()) as { value: { status: string } }).value.status).toBe('paid');

    const ctl = (path: string) => fetch(`${p.fake.url}/_control/creem/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ eventId }) });
    await ctl('redeliver');
    await ctl('redeliver');
    const resent = (await (await ctl('resend')).json()) as { eventId: string };
    eventIds.push(resent.eventId);
    const all = await until(async () => {
      const d = (await fakeDeliveries(p.fake)).filter((x) => x.eventType === 'checkout.completed');
      return d.length >= 4 ? d : undefined;
    }, 10_000);
    expect(all!.every((d) => d.status === 200)).toBe(true);

    const rows = await inboxRows(p.pool, { businessKey: o.checkoutId });
    expect(rows.map((r) => r.state).sort()).toEqual(['duplicate', 'processed']);
    expect(rows.find((r) => r.state === 'duplicate')!.provider_event_id).toBe(resent.eventId);

    const passes = await passOf(o.orderId);
    expect(passes).toHaveLength(1);
    expect(passes[0]).toMatchObject({ source: 'purchase', device_id: o.device, payment_email: o.email, account: null });
    const row = (await orderRows(p.pool, { id: o.orderId }))[0]!;
    expect(row).toMatchObject({ status: 'paid', internal: null });
    expect(row.creem_transaction_id).toMatch(/^tran_/);
    expect(row.provider_email).toBe(o.email);
    expect(Number(row.paid_amount_cents)).toBe(700);
    expect((await session(o.jar)).hasPass).toBe(true);
  });

  it('an account order → the pass is the account’s (AC-17, [А16])', async () => {
    const jar = newJar();
    expect((await signIn(p.h, p.redis, jar, testEmail('pr-acc'))).status).toBe(200);
    const account = await subjectOf(p.h, jar);
    const o = await order('pr-acc-pay', jar);
    expect(o.subject).toBe(account);
    const res = await send(completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId }));
    expect(await stateOf(res)).toBe('processed');
    const passes = await passOf(o.orderId);
    expect(passes).toHaveLength(1);
    expect(passes[0]!.account).toBe(account);
    expect((await session(jar)).hasPass).toBe(true);
  });

  it('request_id absent → metadata.orderId finds the order', async () => {
    const o = await order('pr-meta');
    const res = await send(completedEvent({ orderId: null, metadataOrderId: o.orderId, checkoutId: o.checkoutId }));
    expect(await stateOf(res)).toBe('processed');
    expect(await passOf(o.orderId)).toHaveLength(1);
  });

  it('no order → 200 `unmatched` + payments/unknown-order page, nothing granted (AC-19)', async () => {
    const raw = completedEvent({ orderId: randomUUID(), metadataOrderId: null, checkoutId: `ch_${randomBytes(6).toString('hex')}` });
    const res = await send(raw);
    expect(res.status).toBe(200);
    expect(await stateOf(res)).toBe('unmatched');
    const id = (JSON.parse(raw) as { id: string }).id;
    expect((await inboxRows(p.pool, { eventId: id }))[0]!.state).toBe('unmatched');
    expect(alarms.filter((a) => a.code === 'payments/unknown-order')).toEqual([{ level: 'page', source: 'payments', code: 'payments/unknown-order', details: { eventId: id } }]);
  });

  it('another event type → 200 `ignored`, no change (AC-25)', async () => {
    const o = await order('pr-ign');
    const eventId = `evt_${randomBytes(8).toString('hex')}`;
    const res = await send(JSON.stringify({ id: eventId, eventType: 'subscription.active', created_at: Date.now(), object: { id: 'sub_x', metadata: { orderId: o.orderId } } }));
    expect(res.status).toBe(200);
    expect(await stateOf(res)).toBe('ignored');
    expect((await inboxRows(p.pool, { eventId }))[0]!.state).toBe('ignored');
    expect((await orderRows(p.pool, { id: o.orderId }))[0]!.status).toBe('pending');
  });

  it('issuedAt = paidAt = the event instant, even when it arrives late (EC-9, [А5])', async () => {
    const o = await order('pr-late');
    const paidAt = Date.now() - 3 * 60_000;
    expect(await stateOf(await send(completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId, createdAt: paidAt })))).toBe('processed');
    expect(Number((await orderRows(p.pool, { id: o.orderId }))[0]!.paid_at)).toBe(paidAt);
    expect(new Date((await passOf(o.orderId))[0]!.issued_at as string).getTime()).toBe(paidAt);
  });

  it('the price changes while the buyer pays → the order price wins (EC-10); a wrong amount → no pass (AC-20)', async () => {
    const o = await order('pr-price');
    const wrong = await order('pr-wrong');
    version = await selectPass(p.h, { reset: false, amount: 900 });
    try {
      expect(await stateOf(await send(completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId, amount: 700 })))).toBe('processed');
      expect(await passOf(o.orderId)).toHaveLength(1);

      expect(await stateOf(await send(completedEvent({ orderId: wrong.orderId, checkoutId: wrong.checkoutId, amount: 900 })))).toBe('processed');
      expect(await passOf(wrong.orderId)).toHaveLength(0);
      // The auto-refund runs at once (P6): the synthetic transaction is unknown to the fake → `refundDue`.
      expect((await orderRows(p.pool, { id: wrong.orderId }))[0]).toMatchObject({ status: 'paid', internal: 'refundDue', refund_reason: 'mismatch' });
      expect(alarms.filter((a) => a.code === 'payments/mismatch')).toEqual([{ level: 'page', source: 'payments', code: 'payments/mismatch', details: { orderId: wrong.orderId } }]);
    } finally {
      version = await selectPass(p.h, { reset: false, amount: 700 });
    }
  });

  it('refund.created → refunded + pass revoked + session refunded; dispute.created → refunded/dispute + alarm (AC-31, AC-32, P6 W20)', async () => {
    const jar = newJar();
    const o = await order('pr-refund', jar);
    expect(await stateOf(await send(completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId })))).toBe('processed');
    expect((await session(jar)).hasPass).toBe(true);
    const tx = String((await orderRows(p.pool, { id: o.orderId }))[0]!.creem_transaction_id);
    const refundedAt = Date.now() - 1000;
    expect(await stateOf(await send(refundEvent({ transactionId: tx, orderId: o.orderId, checkoutId: o.checkoutId, createdAt: refundedAt })))).toBe('processed');
    expect((await orderRows(p.pool, { id: o.orderId }))[0]).toMatchObject({ status: 'refunded', refund_reason: 'merchant', internal: null });
    expect(Number((await orderRows(p.pool, { id: o.orderId }))[0]!.refunded_at)).toBe(refundedAt);
    expect((await passOf(o.orderId))[0]!.revoked_at).not.toBeNull();
    const s = (await session(jar)) as { hasPass: boolean; passRefund?: unknown };
    expect(s.hasPass).toBe(false);
    expect(s.passRefund).toEqual({ status: 'refunded', refundedAt });

    // A dispute found by the transaction id alone (no checkout in the event).
    const d = await order('pr-dispute');
    expect(await stateOf(await send(completedEvent({ orderId: d.orderId, checkoutId: d.checkoutId })))).toBe('processed');
    const dtx = String((await orderRows(p.pool, { id: d.orderId }))[0]!.creem_transaction_id);
    expect(await stateOf(await send(refundEvent({ type: 'dispute.created', transactionId: dtx })))).toBe('processed');
    expect((await orderRows(p.pool, { id: d.orderId }))[0]).toMatchObject({ status: 'refunded', refund_reason: 'dispute' });
    expect((await passOf(d.orderId))[0]!.revoked_at).not.toBeNull();
    expect(alarms.filter((a) => a.code === 'payments/dispute')).toEqual([{ level: 'page', source: 'payments', code: 'payments/dispute', details: { orderId: d.orderId } }]);
  });
});

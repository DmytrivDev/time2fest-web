/**
 * SPEC-17 W18 — order-independence of `checkout.completed` ([А6]; AC-18, EC-3): a verified payment turns a `cancelled`
 * or `expired` order into `paid` and grants the pass; on a `refunded` order it changes nothing and grants nothing; on an
 * `erased` order it pays and flags the auto-refund instead of granting ([А24]). A refund before `checkout.completed` → `refunded`, no pass (EC-4).
 */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testEmail } from '../support/testEmail';
import { completedEvent, orderRows, paymentsHarness, postWebhook, refundEvent, selectPass, startOrder, type PaymentsHarness, type StartedOrder } from './payments-support';

let p: PaymentsHarness;
let version = 0;
const subjects: string[] = [];
const orderIds: string[] = [];

const order = async (tag: string): Promise<StartedOrder> => {
  const o = await startOrder(p, version, testEmail(tag));
  subjects.push(o.subject);
  orderIds.push(o.orderId);
  return o;
};
const passOf = async (orderId: string) => (await p.pool.query('SELECT * FROM passes WHERE grant_ref = $1', [`creem:${orderId}`])).rows;
const complete = async (o: StartedOrder) => {
  const res = await postWebhook(p.h, completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId }));
  expect(res.status).toBe(200);
  return ((await res.json()) as { value: { state: string } }).value.state;
};
const statusOf = async (orderId: string) => (await orderRows(p.pool, { id: orderId }))[0]!;

beforeAll(async () => {
  p = await paymentsHarness();
  version = await selectPass(p.h);
}, 300_000);
afterAll(async () => {
  await p.pool.query('DELETE FROM payment_events WHERE order_id = ANY($1::uuid[])', [orderIds]);
  await p.pool.query('DELETE FROM passes WHERE grant_ref = ANY($1::text[])', [orderIds.map((id) => `creem:${id}`)]);
  await p.pool.query('DELETE FROM orders WHERE subject = ANY($1::text[])', [subjects]);
  await p.close();
});

describe('checkout.completed in any order', { timeout: 120_000 }, () => {
  it('cancelled by the buyer, then paid in another tab → paid + pass (EC-3)', async () => {
    const o = await order('ord-cancel');
    const cancelled = await p.h.call(`/api/orders/${o.orderId}/cancel`, { body: {}, jar: o.jar });
    expect(cancelled.status).toBe(200);
    expect((await statusOf(o.orderId)).status).toBe('cancelled');
    expect(await complete(o)).toBe('processed');
    expect(await statusOf(o.orderId)).toMatchObject({ status: 'paid', internal: null });
    expect(await passOf(o.orderId)).toHaveLength(1);
  });

  it('expired, then paid → paid + pass (AC-18)', async () => {
    const o = await order('ord-exp');
    await p.pool.query(`UPDATE orders SET status = 'expired' WHERE id = $1::uuid`, [o.orderId]);
    expect(await complete(o)).toBe('processed');
    expect((await statusOf(o.orderId)).status).toBe('paid');
    expect(await passOf(o.orderId)).toHaveLength(1);
  });

  it('refunded, then a late checkout.completed → stays refunded, no pass (AC-18)', async () => {
    const o = await order('ord-ref');
    await p.pool.query(`UPDATE orders SET status = 'refunded', refund_reason = 'merchant' WHERE id = $1::uuid`, [o.orderId]);
    expect(await complete(o)).toBe('processed');
    expect((await statusOf(o.orderId)).status).toBe('refunded');
    expect(await passOf(o.orderId)).toHaveLength(0);
  });

  it('cancelled by erasure, then paid → paid + refundNeeded(account-deleted), no pass ([А24], EC-16 flag)', async () => {
    const o = await order('ord-erased');
    await p.pool.query(`UPDATE orders SET status = 'cancelled', internal = 'erased' WHERE id = $1::uuid`, [o.orderId]);
    expect(await complete(o)).toBe('processed');
    // The auto-refund runs at once (P6): the synthetic transaction is unknown to the fake → `refundDue`.
    expect(await statusOf(o.orderId)).toMatchObject({ status: 'paid', internal: 'refundDue', refund_reason: 'account-deleted' });
    expect(await passOf(o.orderId)).toHaveLength(0);
  });

  it('refund.created before checkout.completed → refunded, no pass; the late completed changes nothing (EC-4, [А6])', async () => {
    const o = await order('ord-refund-first');
    const tx = `tran_${randomBytes(6).toString('hex')}`;
    const res = await postWebhook(p.h, refundEvent({ transactionId: tx, orderId: o.orderId, checkoutId: o.checkoutId }));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { value: { state: string } }).value.state).toBe('processed');
    expect(await statusOf(o.orderId)).toMatchObject({ status: 'refunded', refund_reason: 'merchant' });
    expect(await passOf(o.orderId)).toHaveLength(0);
    expect(await complete(o)).toBe('processed');
    expect((await statusOf(o.orderId)).status).toBe('refunded');
    expect(await passOf(o.orderId)).toHaveLength(0);
  });
});

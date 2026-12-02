/**
 * SPEC-17 W18 — NFR-2 / AC-27: from the webhook to `paid` being visible — on the buyer's poll (`GET /api/orders/:id`,
 * 50 account orders, webhooks 10 at a time) and on the account's personal `orders` channel — p95 ≤ 3 s; the channel
 * event is the C3 envelope `{type:'order', id, data:{type:'order', order}}` with `status: 'paid'`.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { signIn } from '../support/authClient';
import { testEmail } from '../support/testEmail';
import { completedEvent, newJar, paymentsHarness, postWebhook, selectPass, startOrder, type PaymentsHarness, type StartedOrder } from './payments-support';

let p: PaymentsHarness;
let version = 0;
const subjects: string[] = [];
const orderIds: string[] = [];
const P95_MS = 3_000;

const track = (o: StartedOrder) => {
  subjects.push(o.subject);
  orderIds.push(o.orderId);
  return o;
};
const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * 0.95) - 1]!;

beforeAll(async () => {
  p = await paymentsHarness();
  version = await selectPass(p.h);
}, 300_000);
afterAll(async () => {
  vi.restoreAllMocks();
  await p.pool.query('DELETE FROM payment_events WHERE order_id = ANY($1::uuid[])', [orderIds]);
  await p.pool.query('DELETE FROM passes WHERE grant_ref = ANY($1::text[])', [orderIds.map((id) => `creem:${id}`)]);
  await p.pool.query('DELETE FROM orders WHERE subject = ANY($1::text[])', [subjects]);
  await p.close();
});

describe('webhook → paid latency', { timeout: 240_000 }, () => {
  it('50 account orders: p95 webhook → paid on poll ≤ 3 s (NFR-2)', async () => {
    const orders: StartedOrder[] = [];
    for (let i = 0; i < 50; i += 1) orders.push(track(await startOrder(p, version, testEmail(`lat-${i}`))));

    const visibleAfter = async (o: StartedOrder): Promise<number> => {
      const t0 = performance.now();
      const res = await postWebhook(p.h, completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId }));
      expect(res.status).toBe(200);
      for (;;) {
        const polled = (await (await p.h.call(`/api/orders/${o.orderId}`, { jar: o.jar })).json()) as { value: { status: string } };
        if (polled.value.status === 'paid') return performance.now() - t0;
        if (performance.now() - t0 > 10_000) return Number.POSITIVE_INFINITY;
        await new Promise((r) => setTimeout(r, 50));
      }
    };
    const took: number[] = [];
    for (let i = 0; i < orders.length; i += 10) took.push(...(await Promise.all(orders.slice(i, i + 10).map(visibleAfter))));
    expect(took).toHaveLength(50);
    expect(p95(took)).toBeLessThanOrEqual(P95_MS);
  });

  it('an account order: the `order` event reaches the personal channel ≤ 3 s after the webhook (AC-27)', async () => {
    const publisher = p.h.deps.realtime?.publisher;
    expect(publisher, 'realtime publisher of the test stack').toBeDefined();
    const seen: { at: number; channel: string; key: string; msg: unknown }[] = [];
    const real = publisher!.publish.bind(publisher);
    vi.spyOn(publisher!, 'publish').mockImplementation(async (channel, key, msg) => {
      const out = await real(channel, key, msg);
      seen.push({ at: performance.now(), channel: String(channel), key: String(key), msg });
      return out;
    });
    const jar = newJar();
    expect((await signIn(p.h, p.redis, jar, testEmail('lat-acc'))).status).toBe(200);
    const o = track(await startOrder(p, version, testEmail('lat-acc-pay'), jar));
    seen.length = 0;
    const t0 = performance.now();
    expect((await postWebhook(p.h, completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId }))).status).toBe(200);
    const deadline = t0 + 5_000;
    while (!seen.some((s) => s.channel === 'orders') && performance.now() < deadline) await new Promise((r) => setTimeout(r, 25));
    const event = seen.find((s) => s.channel === 'orders');
    expect(event).toBeDefined();
    expect(event!.at - t0).toBeLessThanOrEqual(P95_MS);
    expect(event!.key).toBe(o.subject);
    expect(event!.msg).toMatchObject({ type: 'order', data: { type: 'order', order: { id: o.orderId, status: 'paid' } } });
  });
});

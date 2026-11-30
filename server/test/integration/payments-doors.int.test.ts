/**
 * SPEC-17 W32 — the payments test doors (AC-45, AC-14: they replace the `paypro-webhook` stub):
 * - `payments-config {fakeBase, webhookUrl}` points the Creem client at a second fake and tells that fake where to
 *   deliver its webhooks: a start then lands on the second fake, its payment makes the order `paid` (the names the web
 *   contract test `tests/contract/checkout.http.test.ts` uses: this door + the fake's `/_control/creem/pay {orderId}`);
 *   `{fakeBase: null}` → back to the env's base; a non-loopback base → `validation`/`invalid-input`;
 * - `payments-tick {job}` → one forced run of that runner job; an unknown job → `validation`/`invalid-input`.
 * (Outside the `test` class they are 404: `doors-gating` unit, `doors-404` e2e.)
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFakeCreem } from '../../../fakes/creem/server.mjs';
import { testEmail } from '../support/testEmail';
import {
  fakeRequests,
  orderRows,
  paymentsHarness,
  selectPass,
  startOrder,
  until,
  webhookForwarder,
  type FakeCreem,
  type PaymentsHarness,
} from './payments-support';

let p: PaymentsHarness;
let other: FakeCreem;
let forwarder: { url: string; close(): Promise<void> };
let version = 0;
const orderIds: string[] = [];
const subjects: string[] = [];

interface Answer {
  status: number;
  ok: boolean;
  value?: Record<string, unknown>;
  error?: { code: string; reason?: string };
}
const door = async (name: string, body: unknown): Promise<Answer> => {
  const res = await p.h.call(`/api/_test/${name}`, { body });
  return { status: res.status, ...((await res.json()) as Omit<Answer, 'status'>) };
};
const starts = async (fake: FakeCreem) => (await fakeRequests(fake)).filter((r) => r.method === 'POST' && r.path === '/v1/checkouts');

beforeAll(async () => {
  p = await paymentsHarness();
  other = (await startFakeCreem({ port: 0 })) as FakeCreem;
  forwarder = await webhookForwarder(p.h);
  version = await selectPass(p.h);
}, 300_000);
afterAll(async () => {
  await door('payments-config', { fakeBase: null });
  await p.pool.query('DELETE FROM payment_events WHERE order_id = ANY($1::uuid[])', [orderIds]);
  await p.pool.query('DELETE FROM passes WHERE grant_ref = ANY($1::text[])', [orderIds.map((id) => `creem:${id}`)]);
  await p.pool.query('DELETE FROM orders WHERE id = ANY($1::uuid[]) OR subject = ANY($2::text[])', [orderIds, subjects]);
  await forwarder.close();
  await other.close();
  await p.close();
});

describe('payments-config', { timeout: 60_000 }, () => {
  it('points the Creem client at another fake; its pay control by order id makes the order paid; null → back to the env', async () => {
    const cfg = await door('payments-config', { fakeBase: other.url, webhookUrl: forwarder.url });
    expect(cfg).toMatchObject({ status: 200, ok: true, value: { mode: 'test', fakeBase: other.url, creem: 'on' } });

    const before = (await starts(p.fake)).length;
    const o = await startOrder(p, version, testEmail('door-cfg'));
    orderIds.push(o.orderId);
    subjects.push(o.subject);
    expect(await starts(other)).toHaveLength(1);
    expect(await starts(p.fake)).toHaveLength(before);

    const paid = await fetch(`${other.url}/_control/creem/pay`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderId: o.orderId }),
    });
    expect(paid.status).toBe(200);
    const row = await until(async () => {
      const r = (await orderRows(p.pool, { id: o.orderId }))[0];
      return r?.status === 'paid' ? r : undefined;
    }, 15_000);
    expect(row, 'order not paid through the configured fake').toBeDefined();

    const back = await door('payments-config', { fakeBase: null });
    expect(back).toMatchObject({ status: 200, ok: true, value: { fakeBase: null, creem: 'on' } });
    const q = await startOrder(p, version, testEmail('door-env'));
    orderIds.push(q.orderId);
    subjects.push(q.subject);
    expect(await starts(other)).toHaveLength(1);
    expect((await starts(p.fake)).length).toBe(before + 1);
  });

  it('a non-loopback base or an unknown field → validation; nothing changes', async () => {
    const bad = await door('payments-config', { fakeBase: 'https://api.creem.io' });
    expect(bad.status).toBe(400);
    expect(bad.error).toMatchObject({ code: 'validation', reason: 'invalid-input' });
    const extra = await door('payments-config', { fakeBase: null, apiKey: 'x' });
    expect(extra.status).toBe(400);
    expect((await door('payments-config', {})).value).toMatchObject({ fakeBase: null });
  });
});

describe('payments-tick', { timeout: 60_000 }, () => {
  it('runs one named job now (forced) and answers its result; an unknown job → validation', async () => {
    const r = await door('payments-tick', { job: 'health' });
    expect(r).toMatchObject({ status: 200, ok: true, value: { jobs: { health: 'ran' } } });
    const at = await door('payments-tick', { job: 'reconcile', now: new Date().toISOString() });
    expect(at.status).toBe(200);
    expect(Object.keys(at.value?.jobs as object)).toEqual(['reconcile']);
    const bad = await door('payments-tick', { job: 'paypro' });
    expect(bad.status).toBe(400);
    expect(bad.error).toMatchObject({ code: 'validation', reason: 'invalid-input' });
  });
});

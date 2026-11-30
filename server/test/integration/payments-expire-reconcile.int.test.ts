/**
 * SPEC-17 W30 — expiry and reconciliation over the fake Creem (AC-29, AC-39, EC-1):
 * - +61 min with the Creem checkout still `pending` → `expired` (+ one card-testing signal); an `open` order without a
 *   session → `expired` with no Creem call; at +59 min nothing happens;
 * - Creem says `completed` but no webhook came → stays `pending` and one `payments/reconcile` for the order;
 * - Creem `down` → stays `pending`;
 * - reconcile with one paid-without-webhook and one refunded-with-active-pass → ONE alarm with the two order ids; it
 *   never grants or revokes;
 * - 101 paid transactions → three search pages of 50, one alarm listing 20 ids and counting the rest.
 * Jobs are driven by `tick(now, [job])` on the server clock. Orders left by earlier files are aged out of the windows
 * first (this worktree's test database; integration files run one at a time).
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAKE_API_KEY } from '../../../fakes/creem/server.mjs';
import { cardTestingOf, paymentsRunnerOf, reconcileOf } from '../../src/endpoints/deps';
import { CARD_TESTING_KEYS, EXPIRED_WINDOW_MS } from '../../src/payments/cardTesting';
import { RECONCILE_KEYS } from '../../src/payments/reconcile';
import { EXPIRE_KEYS } from '../../src/payments/expire';
import { slidingWindow } from '../../src/payments/window';
import type { AlarmInput } from '../../src/ports';
import { testEmail } from '../support/testEmail';
import {
  FAKE_PRODUCT_ID,
  fakeKnobs,
  fakeRequests,
  orderRows,
  payCheckout,
  paymentsHarness,
  resetFake,
  selectPass,
  startOrder,
  until,
  webhookForwarder,
  type PaymentsHarness,
  type StartedOrder,
} from './payments-support';

let p: PaymentsHarness;
let version = 0;
let forwarder: { url: string; close(): Promise<void> };
let alarms: AlarmInput[] = [];
const subjects: string[] = [];
const orderIds: string[] = [];
const MIN = 60_000;
const DAY = 24 * 60 * MIN;

const now = () => Math.max(p.h.deps.clock.now(), Date.now()) + 1_000;
const tick = (at: number, job: 'expire' | 'reconcile') => paymentsRunnerOf(p.h.deps).tick(at, [job]);
const row = async (id: string) => (await orderRows(p.pool, { id }))[0]!;
const reconcileAlarms = () => alarms.filter((a) => a.code === 'payments/reconcile');
const passOf = async (orderId: string) => (await p.pool.query('SELECT * FROM passes WHERE grant_ref = $1', [`creem:${orderId}`])).rows;
const expiredSignals = (at: number) => slidingWindow(() => p.h.deps.redis, CARD_TESTING_KEYS.expired, EXPIRED_WINDOW_MS, 60_000).count(at);

async function order(tag: string): Promise<StartedOrder> {
  const o = await startOrder(p, version, testEmail(tag));
  subjects.push(o.subject);
  orderIds.push(o.orderId);
  return o;
}

/** Moves every order (ours from earlier tests and other files') out of the expiry and reconcile windows. */
async function ageOut(): Promise<void> {
  await p.pool.query(
    `UPDATE orders SET status = CASE WHEN status IN ('open', 'pending') THEN 'cancelled' ELSE status END,
       created_at = created_at - $1::bigint, updated_at = updated_at - $1::bigint,
       pending_since = pending_since - $1::bigint, paid_at = paid_at - $1::bigint`,
    [30 * DAY],
  );
}

/** A paid Creem transaction made on the fake directly (no order of ours, no webhook). */
async function fakePaidTransaction(): Promise<void> {
  const res = await fetch(`${p.fake.url}/v1/checkouts`, {
    method: 'POST',
    headers: { 'x-api-key': FAKE_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ product_id: FAKE_PRODUCT_ID, request_id: randomUUID(), success_url: 'https://example.test/ok' }),
  });
  const id = ((await res.json()) as { id: string }).id;
  expect((await payCheckout(p.fake, id)).ok).toBe(true);
}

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
  await ageOut();
  await cardTestingOf(p.h.deps).reset();
  await reconcileOf(p.h.deps).reset();
  await p.h.deps.redis.deleteByPrefix(`${EXPIRE_KEYS.completedAlarm}:`);
});
afterAll(async () => {
  vi.restoreAllMocks();
  await forwarder?.close();
  if (p) {
    await cardTestingOf(p.h.deps).reset();
    await reconcileOf(p.h.deps).reset();
    await p.pool.query('DELETE FROM payment_events WHERE order_id = ANY($1::uuid[])', [orderIds]);
    await p.pool.query('DELETE FROM passes WHERE grant_ref = ANY($1::text[])', [orderIds.map((id) => `creem:${id}`)]);
    await p.pool.query('DELETE FROM orders WHERE id = ANY($1::uuid[]) OR subject = ANY($2::text[])', [orderIds, subjects]);
    await p.close();
  }
});

describe('expiry (AC-29, EC-1)', { timeout: 60_000 }, () => {
  it('+61 min with the Creem checkout pending → expired and one card-testing signal; +59 min → nothing', async () => {
    const o = await order('ex-pending');
    const t0 = Number((await row(o.orderId)).pending_since);
    await tick(t0 + 59 * MIN, 'expire');
    expect((await row(o.orderId)).status).toBe('pending');
    await tick(t0 + 61 * MIN, 'expire');
    expect((await row(o.orderId)).status).toBe('expired');
    expect(await expiredSignals(t0 + 61 * MIN)).toBe(1);
    expect(reconcileAlarms()).toHaveLength(0);
    const asked = (await fakeRequests(p.fake)).filter((r) => r.method === 'GET' && r.path.startsWith(`/v1/checkouts?checkout_id=${o.checkoutId}`));
    expect(asked.length).toBeGreaterThanOrEqual(1);
  });

  it('Creem expired the checkout → expired', async () => {
    const o = await order('ex-expired');
    await fetch(`${p.fake.url}/_control/creem/expire`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ checkoutId: o.checkoutId }) });
    await tick(Number((await row(o.orderId)).pending_since) + 61 * MIN, 'expire');
    expect((await row(o.orderId)).status).toBe('expired');
  });

  it('an open order without a session → expired with no Creem call', async () => {
    const o = await order('ex-open');
    await p.pool.query(`UPDATE orders SET status = 'open', creem_checkout_id = NULL, pending_since = NULL WHERE id = $1::uuid`, [o.orderId]);
    const before = (await fakeRequests(p.fake)).length;
    await tick(Number((await row(o.orderId)).created_at) + 61 * MIN, 'expire');
    expect((await row(o.orderId)).status).toBe('expired');
    expect((await fakeRequests(p.fake)).length).toBe(before);
    expect(await expiredSignals(Number((await row(o.orderId)).created_at) + 61 * MIN)).toBe(0);
  });

  it('Creem says completed, no webhook → stays pending + one payments/reconcile (once a day)', async () => {
    const o = await order('ex-completed');
    expect((await payCheckout(p.fake, o.checkoutId)).ok).toBe(true); // no webhookUrl → no event
    const t = Number((await row(o.orderId)).pending_since) + 61 * MIN;
    await tick(t, 'expire');
    await tick(t + MIN, 'expire');
    const r = await row(o.orderId);
    expect(r.status).toBe('pending');
    expect(await passOf(o.orderId)).toHaveLength(0);
    expect(reconcileAlarms()).toEqual([{ level: 'page', source: 'payments', code: 'payments/reconcile', details: { orderId: o.orderId, kind: 'paid-not-issued' } }]);
  });

  it('Creem down → stays pending; up → expired', async () => {
    const o = await order('ex-down');
    const t = Number((await row(o.orderId)).pending_since) + 61 * MIN;
    await fakeKnobs(p.fake, { down: true });
    await tick(t, 'expire');
    expect((await row(o.orderId)).status).toBe('pending');
    await fakeKnobs(p.fake, { down: false });
    await tick(t + MIN, 'expire');
    expect((await row(o.orderId)).status).toBe('expired');
  });
});

describe('reconciliation (AC-39, DR-10)', { timeout: 120_000 }, () => {
  it('paid without webhook + refunded with an active pass → one alarm with the two order ids; nothing granted or revoked', async () => {
    // A granted order: paid with the webhook delivered.
    await fakeKnobs(p.fake, { webhookUrl: forwarder.url });
    const granted = await order('rc-granted');
    const tx = (await payCheckout(p.fake, granted.checkoutId)).transactionId!;
    expect(await until(async () => ((await passOf(granted.orderId)).length === 1 && (await row(granted.orderId)).status === 'paid' ? true : undefined), 15_000)).toBe(true);
    // Webhooks stop; Creem refunds it (dashboard) and takes a second payment we never hear about.
    await fakeKnobs(p.fake, { webhookUrl: null });
    await fetch(`${p.fake.url}/_control/creem/refund-dashboard`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ transactionId: tx }) });
    const silent = await order('rc-silent');
    expect((await payCheckout(p.fake, silent.checkoutId)).ok).toBe(true);

    await tick(now(), 'reconcile');

    const got = reconcileAlarms();
    expect(got).toHaveLength(1);
    const d = got[0]!.details as { orderIds: string[]; count: number; more: number; kind: string; orderId: string };
    expect([...d.orderIds].sort()).toEqual([granted.orderId, silent.orderId].sort());
    expect(d.count).toBe(2);
    expect(d.more).toBe(0);
    expect(d.orderIds).toContain(d.orderId);
    // Never grants or revokes (DR-10).
    expect((await row(silent.orderId)).status).toBe('pending');
    expect(await passOf(silent.orderId)).toHaveLength(0);
    expect((await row(granted.orderId)).status).toBe('paid');
    expect((await passOf(granted.orderId))[0]!.revoked_at).toBeNull();
    expect(await reconcileOf(p.h.deps).lastRunAt()).not.toBeNull();
  });

  it('a clean window → no alarm; a run waits for its slot unless forced', async () => {
    const t = now();
    await tick(t, 'reconcile');
    expect(reconcileAlarms()).toHaveLength(0);
    expect(await reconcileOf(p.h.deps).lastRunAt()).toBe(t);
    // Not forced and not due (the slot was run) → the last run stays.
    await reconcileOf(p.h.deps).job.run(t + 30_000, { forced: false });
    expect(await reconcileOf(p.h.deps).lastRunAt()).toBe(t);
  });

  it('Creem down → the run fails and is not recorded', async () => {
    await fakeKnobs(p.fake, { down: true });
    expect(await tick(now(), 'reconcile')).toEqual({ reconcile: 'failed' });
    expect(await p.h.deps.redis.get(RECONCILE_KEYS.lastRunAt)).toBeNull();
    await fakeKnobs(p.fake, { down: false });
  });

  it('101 paid transactions → three pages of 50, one alarm listing 20 and counting the rest', async () => {
    for (let i = 0; i < 101; i++) await fakePaidTransaction();
    await tick(now(), 'reconcile');
    const pages = (await fakeRequests(p.fake)).filter((r) => r.method === 'GET' && r.path.startsWith('/v1/transactions/search'));
    expect(pages).toHaveLength(3);
    expect(pages.map((r) => new URL(r.path, 'http://x').searchParams.get('page_number')).sort()).toEqual(['1', '2', '3']);
    expect(pages.every((r) => new URL(r.path, 'http://x').searchParams.get('page_size') === '50')).toBe(true);
    const got = reconcileAlarms();
    expect(got).toHaveLength(1);
    const d = got[0]!.details as { orderIds: string[]; count: number; more: number; kind: string };
    expect(d.count).toBe(101);
    expect(d.orderIds).toHaveLength(20);
    expect(d.more).toBe(81);
    expect(d.kind).toBe('paid-not-issued');
  });
});

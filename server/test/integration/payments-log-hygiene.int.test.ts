/**
 * SPEC-17 W33 — log and alarm hygiene of payments (AC-49, NFR-7): every log line (info / warn / error) and every
 * alarm raised across a compact replay — start, paid webhook (+ resend), a bad signature, an unknown order, an
 * auto-refund with `refund.created`, a Creem outage tripping the autopause and the health check, a forced reconcile —
 * holds no email, no Creem key or webhook secret (`creem_` / `whsec_`), no signature value and no raw webhook body.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { autopauseOf, paymentsRunnerOf } from '../../src/endpoints/deps';
import { creemSignature } from '../../src/payments/signature';
import { testEmail } from '../support/testEmail';
import {
  completedEvent,
  FAKE_WEBHOOK_SECRET,
  fakeKnobs,
  orderRows,
  payCheckout,
  paymentsHarness,
  postWebhook,
  resetFake,
  selectPass,
  startOrder,
  until,
  webhookForwarder,
  type PaymentsHarness,
} from './payments-support';

let p: PaymentsHarness;
let forwarder: { url: string; close(): Promise<void> };
let version = 0;
const captured: unknown[] = [];
const orderIds: string[] = [];
const subjects: string[] = [];
const emails: string[] = [];
const signatures: string[] = [];
const bodies: string[] = [];

const waitRow = (id: string, done: (r: Record<string, unknown>) => boolean) =>
  until(async () => {
    const r = (await orderRows(p.pool, { id }))[0];
    return r !== undefined && done(r) ? r : undefined;
  }, 15_000);

beforeAll(async () => {
  p = await paymentsHarness();
  version = await selectPass(p.h);
  forwarder = await webhookForwarder(p.h);
  await resetFake(p.fake);
  await fakeKnobs(p.fake, { webhookUrl: forwarder.url });
  for (const level of ['info', 'warn', 'error'] as const) {
    const orig = p.h.deps.log[level].bind(p.h.deps.log);
    vi.spyOn(p.h.deps.log, level).mockImplementation((f) => {
      captured.push(f);
      orig(f);
    });
  }
  const raise = p.h.deps.alarm.raise.bind(p.h.deps.alarm);
  vi.spyOn(p.h.deps.alarm, 'raise').mockImplementation((a) => {
    captured.push(a);
    raise(a);
  });
}, 300_000);
afterAll(async () => {
  vi.restoreAllMocks();
  await autopauseOf(p.h.deps).reset();
  await forwarder.close();
  await p.pool.query('DELETE FROM payment_events WHERE order_id = ANY($1::uuid[])', [orderIds]);
  await p.pool.query(`DELETE FROM payment_events WHERE projection->>'requestId' = ANY($1::text[])`, [orderIds]);
  await p.pool.query('DELETE FROM passes WHERE grant_ref = ANY($1::text[])', [orderIds.map((id) => `creem:${id}`)]);
  await p.pool.query('DELETE FROM orders WHERE id = ANY($1::uuid[]) OR subject = ANY($2::text[])', [orderIds, subjects]);
  await p.close();
});

describe('payments log hygiene (AC-49)', { timeout: 180_000 }, () => {
  it('no email, key, secret, signature or raw body in any log line or alarm', async () => {
    // Start + paid webhook (+ a resend of the same signed body).
    const email = testEmail('hyg-paid');
    emails.push(email);
    const a = await startOrder(p, version, email);
    orderIds.push(a.orderId);
    subjects.push(a.subject);
    expect((await payCheckout(p.fake, a.checkoutId)).ok).toBe(true);
    expect(await waitRow(a.orderId, (r) => r.status === 'paid')).toBeDefined();

    const raw = completedEvent({ orderId: a.orderId, checkoutId: a.checkoutId, email });
    bodies.push(raw);
    const sig = creemSignature(Buffer.from(raw), FAKE_WEBHOOK_SECRET);
    signatures.push(sig);
    await postWebhook(p.h, raw, { signature: sig });
    // A bad signature and an unknown order.
    const bad = 'ab'.repeat(32);
    signatures.push(bad);
    expect((await postWebhook(p.h, raw, { signature: bad })).status).toBe(401);
    const stray = completedEvent({ orderId: '00000000-0000-4000-8000-000000000000', checkoutId: 'ch_unknown', email: testEmail('hyg-stray') });
    emails.push(testEmail('hyg-stray'));
    bodies.push(stray);
    await postWebhook(p.h, stray);

    // An auto-refund (erased order paid) and the fake's refund.created.
    const remail = testEmail('hyg-refund');
    emails.push(remail);
    const b = await startOrder(p, version, remail);
    orderIds.push(b.orderId);
    subjects.push(b.subject);
    await p.pool.query(`UPDATE orders SET status = 'cancelled', internal = 'erased' WHERE id = $1::uuid`, [b.orderId]);
    expect((await payCheckout(p.fake, b.checkoutId)).ok).toBe(true);
    expect(await waitRow(b.orderId, (r) => r.status === 'refunded')).toBeDefined();

    // A Creem outage: three failed starts trip the autopause; health checks while down and after.
    await fakeKnobs(p.fake, { down: true });
    for (let i = 0; i < 3; i++) {
      const e = testEmail(`hyg-down-${i}`);
      emails.push(e);
      await startOrder(p, version, e).catch(() => undefined);
    }
    const now = Date.now();
    await paymentsRunnerOf(p.h.deps).tick(now + 60_000, ['health']);
    await fakeKnobs(p.fake, { down: false });
    await paymentsRunnerOf(p.h.deps).tick(now + 120_000, ['health']);
    // A forced reconcile.
    await paymentsRunnerOf(p.h.deps).tick(now + 180_000, ['reconcile']);

    expect(captured.length).toBeGreaterThan(5);
    const text = JSON.stringify(captured);
    for (const e of emails) expect(text, `email ${e} leaked`).not.toContain(e);
    expect(text).not.toMatch(/@[a-z0-9-]+\.(test|example|com)/i);
    expect(text).not.toMatch(/creem_(test|live)_|whsec_/);
    for (const s of signatures) expect(text).not.toContain(s);
    for (const body of bodies) {
      expect(text).not.toContain(body);
      expect(text).not.toContain(JSON.stringify(body).slice(1, 60));
    }
    expect(text).not.toContain('"eventType":"checkout.completed","created_at"');
  });
});

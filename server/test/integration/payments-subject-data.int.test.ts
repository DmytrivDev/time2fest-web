/**
 * SPEC-17 W31 — the `orders` subject-data row through the real registry path (`runSubjectDataInScope` over
 * `subjectDataRegistry`, the `auth` row deleting the account in the same run) (AC-46, AC-22, EC-16, К5, [А24]):
 * - export: every order of the subject with `id, status, product, price, createdAt, paidAt, consent` — no email, no
 *   Creem ids;
 * - erase: the pending order → `cancelled` + `internal='erased'`; the paid one stays `paid`; on both rows email,
 *   provider email, device, account, Creem customer id → null, subject → `erased:<uuid>`, return path `/`; amounts,
 *   dates, Creem checkout / transaction ids kept; the customer email / id wiped from the stored event projections;
 * - a payment of the erased order after the erase → no pass, auto-refund (`account-deleted`), the payer's email and
 *   Creem customer id never stored again; no refund mail (no address left);
 * - export after the erase → nothing.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runSubjectDataInScope } from '../../src/auth/subjectData';
import type { MailService } from '../../src/mail/ports';
import { passRefundAutoMailId } from '../../src/mail/templates/passRefundAuto';
import { subjectDataRegistry } from '../../src/registries/subjectData';
import { signIn } from '../support/authClient';
import { testEmail } from '../support/testEmail';
import {
  fakeKnobs,
  fakeRequests,
  newJar,
  orderRows,
  payCheckout,
  paymentsHarness,
  recordingMail,
  resetFake,
  selectPass,
  startOrder,
  subjectOf,
  until,
  webhookForwarder,
  type PaymentsHarness,
  type RecordingMail,
  resetCardTesting,
} from './payments-support';

let p: PaymentsHarness;
let forwarder: { url: string; close(): Promise<void> };
let mail: RecordingMail;
let savedMail: MailService | undefined;
let version = 0;
const orderIds: string[] = [];

const row = async (id: string) => (await orderRows(p.pool, { id }))[0]!;
const waitRow = async (id: string, done: (r: Record<string, unknown>) => boolean) =>
  until(async () => {
    const r = await row(id);
    return done(r) ? r : undefined;
  }, 15_000);
const projections = async (orderId: string) =>
  (await p.pool.query<{ projection: Record<string, unknown> }>(`SELECT projection FROM payment_events WHERE order_id = $1::uuid OR projection->>'requestId' = $2`, [orderId, orderId])).rows.map(
    (r) => r.projection,
  );

beforeAll(async () => {
  p = await paymentsHarness();
  version = await selectPass(p.h);
  await resetCardTesting(p.h);
  forwarder = await webhookForwarder(p.h);
  savedMail = p.h.deps.mail;
  mail = recordingMail();
  p.h.deps.mail = mail as unknown as MailService;
  await resetFake(p.fake);
  await fakeKnobs(p.fake, { webhookUrl: forwarder.url });
}, 300_000);
afterAll(async () => {
  p.h.deps.mail = savedMail;
  await forwarder.close();
  await p.pool.query('DELETE FROM payment_events WHERE order_id = ANY($1::uuid[])', [orderIds]);
  await p.pool.query('DELETE FROM passes WHERE grant_ref = ANY($1::text[])', [orderIds.map((id) => `creem:${id}`)]);
  await p.pool.query('DELETE FROM orders WHERE id = ANY($1::uuid[])', [orderIds]);
  await p.close();
});

describe('orders subject data (AC-46, AC-22, EC-16)', { timeout: 120_000 }, () => {
  it('export → erase (paid kept anonymised, pending cancelled + erased) → late payment auto-refunded, no pass, nothing stored', async () => {
    const jar = newJar();
    const email = testEmail('sd-orders');
    expect((await signIn(p.h, p.redis, jar, email)).status).toBe(200);
    const account = await subjectOf(p.h, jar);
    const a = await startOrder(p, version, email, jar);
    const b = await startOrder(p, version, email, jar);
    orderIds.push(a.orderId, b.orderId);
    expect((await payCheckout(p.fake, a.checkoutId)).ok).toBe(true);
    const paid = await waitRow(a.orderId, (r) => r.status === 'paid' && r.provider_email !== null);
    expect(paid, 'order A not paid').toBeDefined();
    expect(paid!.creem_customer_id).not.toBeNull();
    expect((await projections(a.orderId)).some((x) => 'customerEmail' in x)).toBe(true);

    // Export.
    const exported = await runSubjectDataInScope(p.h.deps, 'export', account, subjectDataRegistry);
    expect(exported.ok).toBe(true);
    const list = (exported as { results: Record<string, unknown> }).results.orders as Record<string, unknown>[];
    expect(list.map((o) => o.id).sort()).toEqual([a.orderId, b.orderId].sort());
    const ea = list.find((o) => o.id === a.orderId)!;
    expect(Object.keys(ea).sort()).toEqual(['consent', 'createdAt', 'id', 'paidAt', 'price', 'product', 'status']);
    expect(ea).toMatchObject({ status: 'paid', product: 'pass', price: { amount: 700, currency: 'USD' } });
    expect(ea.paidAt).toEqual(expect.any(Number));
    expect(list.find((o) => o.id === b.orderId)).toMatchObject({ status: 'pending', paidAt: null });
    expect(JSON.stringify(list)).not.toContain(email);
    expect(JSON.stringify(list)).not.toMatch(/ch_|cust_|tran_/);

    // Erase through the whole registry (the `auth` row deletes the account in the same run).
    const erased = await runSubjectDataInScope(p.h.deps, 'erase', account, subjectDataRegistry);
    expect(erased.ok).toBe(true);
    expect((await p.pool.query('SELECT 1 FROM users WHERE id::text = $1', [account])).rowCount).toBe(0);
    const ra = await row(a.orderId);
    const rb = await row(b.orderId);
    for (const r of [ra, rb]) {
      expect(r).toMatchObject({ email: null, provider_email: null, device_id: null, account_id: null, creem_customer_id: null, return_path: '/' });
      expect(String(r.subject)).toMatch(/^erased:[0-9a-f-]{36}$/);
      expect(r.erased_at).not.toBeNull();
      expect(r.creem_checkout_id).not.toBeNull();
    }
    expect(ra.subject).not.toBe(rb.subject);
    expect(ra).toMatchObject({ status: 'paid', internal: null, creem_transaction_id: paid!.creem_transaction_id });
    expect(Number(ra.paid_amount_cents)).toBe(700);
    expect(Number(ra.paid_at)).toBe(Number(paid!.paid_at));
    expect(rb).toMatchObject({ status: 'cancelled', internal: 'erased' });
    for (const x of await projections(a.orderId)) {
      expect(x).not.toHaveProperty('customerEmail');
      expect(x).not.toHaveProperty('customerId');
    }
    const again = await runSubjectDataInScope(p.h.deps, 'export', account, subjectDataRegistry);
    expect((again as { results: Record<string, unknown> }).results.orders).toEqual([]);

    // The erased order is paid afterwards ([А24]): no pass, auto-refund as account-deleted, nothing personal stored.
    const pb = await payCheckout(p.fake, b.checkoutId);
    expect(pb.ok).toBe(true);
    const settled = await waitRow(b.orderId, (r) => r.status === 'refunded');
    expect(settled, 'erased order not auto-refunded').toBeDefined();
    expect(settled).toMatchObject({ refund_reason: 'account-deleted', provider_email: null, creem_customer_id: null });
    expect((await p.pool.query('SELECT 1 FROM passes WHERE grant_ref = $1', [`creem:${b.orderId}`])).rowCount).toBe(0);
    const refunds = (await fakeRequests(p.fake)).filter((r) => r.path === '/v1/refunds' && r.body?.transaction_id === pb.transactionId);
    expect(refunds).toHaveLength(1);
    for (const x of await projections(b.orderId)) {
      expect(x).not.toHaveProperty('customerEmail');
      expect(x).not.toHaveProperty('customerId');
    }
    expect(mail.sent.filter((m) => m.id === passRefundAutoMailId(b.orderId))).toHaveLength(0);
  });
});

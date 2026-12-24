/**
 * SPEC-17 W24 — refunds and disputes over the fake Creem (its webhooks forwarded into the dispatcher) and a recording
 * mail service (AC-20…AC-23, AC-31…AC-33, AC-48, EC-7, EC-8, EC-13, EC-14):
 * - mismatch → no pass, one `POST /v1/refunds` with the event's transaction id, one mail, one `payments/mismatch`;
 *   the fake's `refund.created` then makes the order `refunded`;
 * - two orders on one email both paid → one pass, the second refunded (`pass-owned`), one refund mail;
 * - account erased (real subject-data path) or its row gone between start and webhook → no pass, refund requested
 *   (no mail after the erase: the order's email is gone);
 * - refunds `down` → `refundDue` + one `payments/refund-due`; `up` → the job refunds once; one mail across retries;
 *   24 h without success → one `payments/refund-overdue`, no more retries;
 * - a Creem-initiated refund of a guest pass attached to an account → `revoked_at`, `hasPass` false, `passRefund` in
 *   the session, schedule write `forbidden`; a new purchase → the active pass again; a dispute → revoke + alarm.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MailService } from '../../src/mail/ports';
import { passRefundAutoMailId } from '../../src/mail/templates/passRefundAuto';
import { autopauseOf, paymentsRunnerOf } from '../../src/endpoints/deps';
import { runSubjectDataInScope } from '../../src/auth/subjectData';
import { subjectDataRegistry } from '../../src/registries/subjectData';
import type { AlarmInput } from '../../src/ports';
import { freshIp, signIn, type CookieJar } from '../support/authClient';
import { testEmail } from '../support/testEmail';
import {
  resetCardTesting,
  legacyGuestOrder,
  fakeKnobs,
  fakeRequests,
  newJar,
  orderRows,
  payCheckout,
  paymentsHarness,
  recordingMail,
  resetFake,
  resetStartIpLimits,
  selectPass,
  signedInJar,
  startBody,
  startOrder,
  subjectOf,
  until,
  webhookForwarder,
  type PaymentsHarness,
  type RecordingMail,
  type StartedOrder,
} from './payments-support';

let p: PaymentsHarness;
let version = 0;
let forwarder: { url: string; close(): Promise<void> };
let mail: RecordingMail;
let savedMail: MailService | undefined;
const subjects: string[] = [];
const orderIds: string[] = [];
const userIds: string[] = [];
let alarms: AlarmInput[] = [];

const MIN = 60_000;
const SUBJECT_WORD = { uk: 'Новорічний пас', en: 'New Year Pass', es: 'Pase de Año Nuevo', fr: 'Pass Nouvel An' } as const;
const track = (o: StartedOrder) => {
  subjects.push(o.subject);
  orderIds.push(o.orderId);
  return o;
};
const order = async (email: string, jar?: CookieJar) => track(await startOrder(p, version, email, jar));
const row = async (id: string) => (await orderRows(p.pool, { id }))[0]!;
const passOf = async (orderId: string) => (await p.pool.query('SELECT * FROM passes WHERE grant_ref = $1', [`creem:${orderId}`])).rows;
const session = async (jar: CookieJar) =>
  ((await (await p.h.call('/api/auth/get-session', { jar })).json()) as { value: { hasPass: boolean; passRefund?: { status: string; refundedAt: number } } }).value;
const refundPosts = async (tx: unknown) => (await fakeRequests(p.fake)).filter((r) => r.path === '/v1/refunds' && r.body?.transaction_id === tx);
const refundMails = (orderId: string) => mail.sent.filter((m) => m.id === passRefundAutoMailId(orderId));
const alarmsOf = (code: string, orderId: string) => alarms.filter((a) => a.code === code && a.details?.orderId === orderId);
/** Pays the order on the fake and waits until the order row satisfies `done`. */
async function pay(o: StartedOrder, done: (r: Record<string, unknown>) => boolean): Promise<Record<string, unknown>> {
  expect((await payCheckout(p.fake, o.checkoutId)).ok).toBe(true);
  const got = await until(async () => {
    const r = await row(o.orderId);
    return done(r) ? r : undefined;
  }, 15_000);
  expect(got, `order ${o.orderId} did not reach the expected state`).toBeDefined();
  return got!;
}
const tick = (at: number) => paymentsRunnerOf(p.h.deps).tick(at, ['refund-retry']);

beforeAll(async () => {
  p = await paymentsHarness();
  version = await selectPass(p.h);
  forwarder = await webhookForwarder(p.h);
  savedMail = p.h.deps.mail;
  const raise = p.h.deps.alarm.raise.bind(p.h.deps.alarm);
  vi.spyOn(p.h.deps.alarm, 'raise').mockImplementation((a) => {
    alarms.push(a);
    raise(a);
  });
}, 300_000);
beforeEach(async () => {
  alarms = [];
  mail = recordingMail();
  p.h.deps.mail = mail as unknown as MailService;
  await resetFake(p.fake);
  await fakeKnobs(p.fake, { webhookUrl: forwarder.url });
  // Refund calls against a `down` fake are Creem failures (AC-34): three of them trip the autopause (P7), which
  // would leave payments off for the next test. Clear the window and put the site back on.
  await autopauseOf(p.h.deps).reset();
  version = await selectPass(p.h);
});
afterAll(async () => {
  vi.restoreAllMocks();
  p.h.deps.mail = savedMail;
  await forwarder.close();
  await p.pool.query('DELETE FROM payment_events WHERE order_id = ANY($1::uuid[])', [orderIds]);
  await p.pool.query('DELETE FROM passes WHERE grant_ref = ANY($1::text[])', [orderIds.map((id) => `creem:${id}`)]);
  await p.pool.query('DELETE FROM orders WHERE id = ANY($1::uuid[]) OR subject = ANY($2::text[])', [orderIds, subjects]);
  await p.close();
});

describe('auto-refunds', { timeout: 120_000 }, () => {
  it('mismatch → no pass, one POST /v1/refunds with the event transaction, one mail, one alarm; refund.created → refunded (AC-20, AC-48)', async () => {
    version = await selectPass(p.h, { reset: false, amount: 500 });
    let o: StartedOrder;
    try {
      o = await order(testEmail('rf-mismatch'));
    } finally {
      version = await selectPass(p.h, { reset: false, amount: 700 });
    }
    const r = await pay(o, (x) => x.status === 'refunded');
    expect(r).toMatchObject({ refund_reason: 'mismatch', internal: null });
    expect(Number(r.paid_amount_cents)).toBe(700);
    expect(await passOf(o.orderId)).toHaveLength(0);
    expect(await refundPosts(r.creem_transaction_id)).toHaveLength(1);
    // The mail goes out after the refund call; `refund.created` may set `refunded` a moment earlier.
    await until(async () => refundMails(o.orderId)[0], 5_000);
    expect(refundMails(o.orderId)).toHaveLength(1);
    expect(refundMails(o.orderId)[0]).toMatchObject({ to: o.email, class: 'other' });
    expect(refundMails(o.orderId)[0]!.text).toContain(o.orderId);
    expect(alarmsOf('payments/mismatch', o.orderId)).toHaveLength(1);
    // No consent mail for an order that went straight to an auto-refund.
    expect(mail.sent.filter((m) => m.to === o.email)).toHaveLength(1);
  });

  it('two orders on one email, both paid → one pass, the second refunded as pass-owned, one refund mail (AC-21, EC-8)', async () => {
    const email = testEmail('rf-two');
    // One account starts both (SPEC-19 AC-22): its second start must not meet a card-testing guard left up by other files.
    await resetCardTesting(p.h);
    const a = await order(email);
    const b = await order(email);
    await pay(a, (x) => x.status === 'paid');
    const rb = await pay(b, (x) => x.status === 'refunded');
    expect(rb.refund_reason).toBe('pass-owned');
    expect(await passOf(a.orderId)).toHaveLength(1);
    expect(await passOf(b.orderId)).toHaveLength(0);
    expect(await refundPosts(rb.creem_transaction_id)).toHaveLength(1);
    expect(refundMails(b.orderId)).toHaveLength(1);
    expect(refundMails(a.orderId)).toHaveLength(0);
  });

  it('second paid order on one email per site locale → the auto-refund letter is in that locale (SPEC-25 AC-39)', async () => {
    const subjectsSeen = new Set<string>();
    for (const locale of ['uk', 'en', 'es', 'fr'] as const) {
      const email = testEmail(`rf-loc-${locale}`);
      await resetCardTesting(p.h);
      const jar = newJar();
      const startIn = async (): Promise<StartedOrder> => {
        await resetStartIpLimits(p.h);
        await signedInJar(p, email, jar);
        const res = await p.h.call('/api/checkout', { body: startBody(version, { locale }), jar });
        const json = (await res.json()) as { ok: boolean; value?: { order: { id: string } } };
        expect(json.ok).toBe(true);
        const r = (await orderRows(p.pool, { id: json.value!.order.id }))[0]!;
        return track({ orderId: String(r.id), checkoutId: String(r.creem_checkout_id), subject: String(r.subject), device: String(r.device_id), email: String(r.email), jar });
      };
      const a = await startIn();
      const b = await startIn();
      expect((await row(b.orderId)).locale).toBe(locale);
      await pay(a, (x) => x.status === 'paid');
      const rb = await pay(b, (x) => x.status === 'refunded');
      expect(rb.refund_reason).toBe('pass-owned');
      const letters = refundMails(b.orderId);
      expect(letters).toHaveLength(1);
      expect(letters[0]!.subject).toContain(SUBJECT_WORD[locale]);
      subjectsSeen.add(letters[0]!.subject);
    }
    expect(subjectsSeen.size).toBe(4);
  });

  it('account erased between start and webhook (the real subject-data path) → order erased, no pass, refund requested (AC-22, [А24])', async () => {
    const jar = newJar();
    const email = testEmail('rf-deleted');
    expect((await signIn(p.h, p.redis, jar, email)).status).toBe(200);
    const account = await subjectOf(p.h, jar);
    userIds.push(account);
    const o = await order(email, jar);
    expect((await runSubjectDataInScope(p.h.deps, 'erase', account, subjectDataRegistry)).ok).toBe(true);
    expect(await row(o.orderId)).toMatchObject({ status: 'cancelled', internal: 'erased', email: null });
    const r = await pay(o, (x) => x.status === 'refunded');
    expect(r.refund_reason).toBe('account-deleted');
    expect(await passOf(o.orderId)).toHaveLength(0);
    expect(await refundPosts(r.creem_transaction_id)).toHaveLength(1);
    // The erase removed the order's email: no address for the refund mail (Creem mails its own receipt).
    expect(refundMails(o.orderId)).toHaveLength(0);
  });

  it('account row gone without the erase (e.g. removed outside CAP-PRIV) → no pass, refund requested, one mail (AC-22)', async () => {
    const jar = newJar();
    const email = testEmail('rf-gone');
    expect((await signIn(p.h, p.redis, jar, email)).status).toBe(200);
    const account = await subjectOf(p.h, jar);
    userIds.push(account);
    const o = await order(email, jar);
    await p.pool.query('DELETE FROM users WHERE id = $1::uuid', [account]);
    const r = await pay(o, (x) => x.status === 'refunded');
    expect(r.refund_reason).toBe('account-deleted');
    expect(await passOf(o.orderId)).toHaveLength(0);
    expect(await refundPosts(r.creem_transaction_id)).toHaveLength(1);
    expect(refundMails(o.orderId)).toHaveLength(1);
  });

  it('refunds down → refundDue + one refund-due alarm; up → the job refunds once; one mail; 24 h → one overdue alarm (AC-23, EC-13)', async () => {
    await fakeKnobs(p.fake, { refundMode: 'down' });
    const o = await order(testEmail('rf-down'));
    await p.pool.query(`UPDATE orders SET status = 'cancelled', internal = 'erased' WHERE id = $1::uuid`, [o.orderId]);
    const due = await pay(o, (x) => x.internal === 'refundDue');
    expect(due.status).toBe('paid');
    // The alarm and the mail follow the `refundDue` write: wait for them instead of racing it.
    await until(async () => (alarmsOf('payments/refund-due', o.orderId).length > 0 && refundMails(o.orderId).length > 0 ? true : undefined), 5_000);
    expect(alarmsOf('payments/refund-due', o.orderId)).toHaveLength(1);
    expect(refundMails(o.orderId)).toHaveLength(1);
    // The wire status stays `paid` ([А2]).
    const tx = due.creem_transaction_id;
    expect(await refundPosts(tx)).toHaveLength(1);

    // Not yet 15 min: the job leaves it alone.
    await tick(Date.now() + 5 * MIN);
    expect(await refundPosts(tx)).toHaveLength(1);
    // Still down after 15 min: a second attempt, still one alarm and one mail.
    await tick(Date.now() + 16 * MIN);
    expect(await refundPosts(tx)).toHaveLength(2);
    expect(alarmsOf('payments/refund-due', o.orderId)).toHaveLength(1);
    expect(refundMails(o.orderId)).toHaveLength(1);

    await fakeKnobs(p.fake, { refundMode: 'succeeded' });
    await tick(Date.now() + 32 * MIN);
    expect(await refundPosts(tx)).toHaveLength(3);
    const done = await until(async () => {
      const r = await row(o.orderId);
      return r.status === 'refunded' ? r : undefined;
    }, 10_000);
    expect(done).toMatchObject({ status: 'refunded', refund_reason: 'account-deleted' });
    expect(refundMails(o.orderId)).toHaveLength(1);

    // A second order that never recovers: 24 h after the first failure → one overdue alarm, then no retries.
    await fakeKnobs(p.fake, { refundMode: 'down' });
    const q = await order(testEmail('rf-overdue'));
    await p.pool.query(`UPDATE orders SET status = 'cancelled', internal = 'erased' WHERE id = $1::uuid`, [q.orderId]);
    const qd = await pay(q, (x) => x.internal === 'refundDue');
    const since = Number(qd.refund_due_since);
    await tick(since + 24 * 60 * MIN + 1);
    await tick(since + 25 * 60 * MIN);
    expect(alarmsOf('payments/refund-overdue', q.orderId)).toHaveLength(1);
    expect(await refundPosts(qd.creem_transaction_id)).toHaveLength(1);
    expect((await row(q.orderId)).refund_overdue_at).not.toBeNull();
  });
});

describe('Creem-initiated refunds and disputes', { timeout: 120_000 }, () => {
  it('guest pass attached to an account, refunded in the dashboard → revoked, hasPass false, passRefund, schedule forbidden; new purchase → active (AC-31, AC-33, EC-7, EC-14)', async () => {
    const jar = newJar();
    const email = testEmail('rf-attached');
    const o = track(await legacyGuestOrder(p, version, email, jar));
    const paid = await pay(o, (x) => x.status === 'paid');
    expect(await until(async () => ((await passOf(o.orderId)).length === 1 ? true : undefined), 5_000)).toBe(true);
    expect((await signIn(p.h, p.redis, jar, email)).status).toBe(200);
    const account = await subjectOf(p.h, jar);
    subjects.push(account);
    expect((await passOf(o.orderId))[0]!.attached_user_id).toBe(account);
    expect((await session(jar)).hasPass).toBe(true);

    const res = await fetch(`${p.fake.url}/_control/creem/refund-dashboard`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ transactionId: paid.creem_transaction_id }),
    });
    expect(res.status).toBe(200);
    const refunded = await until(async () => {
      // The revoke runs right after the `refunded` commit: wait for both.
      const r = await row(o.orderId);
      return r.status === 'refunded' && (await passOf(o.orderId))[0]?.revoked_at != null ? r : undefined;
    }, 10_000);
    expect(refunded).toMatchObject({ refund_reason: 'merchant' });
    expect((await passOf(o.orderId))[0]!.revoked_at).not.toBeNull();
    const s = await session(jar);
    expect(s.hasPass).toBe(false);
    expect(s.passRefund).toEqual({ status: 'refunded', refundedAt: Number(refunded!.refunded_at) });
    const put = await p.h.call('/api/me/schedule', { method: 'PUT', body: { eventIds: [] }, jar, ip: freshIp() });
    expect(((await put.json()) as { error?: { code: string } }).error?.code).toBe('forbidden');
    // A Creem-initiated refund sends no auto-refund mail.
    expect(refundMails(o.orderId)).toHaveLength(0);

    // A new purchase replaces the refunded view with the active pass.
    const again = await order(email, jar);
    await pay(again, (x) => x.status === 'paid');
    await until(async () => ((await session(jar)).hasPass ? true : undefined), 5_000);
    const s2 = await session(jar);
    expect(s2.hasPass).toBe(true);
    expect(s2.passRefund).toBeUndefined();
  });

  it('dispute → refunded/dispute, pass revoked, payments/dispute page (AC-32)', async () => {
    const jar = newJar();
    const o = await order(testEmail('rf-dispute'), jar);
    const paid = await pay(o, (x) => x.status === 'paid');
    await until(async () => ((await passOf(o.orderId)).length === 1 ? true : undefined), 5_000);
    await fetch(`${p.fake.url}/_control/creem/dispute`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ transactionId: paid.creem_transaction_id }),
    });
    const r = await until(async () => {
      const x = await row(o.orderId);
      return x.status === 'refunded' && (await passOf(o.orderId))[0]?.revoked_at != null ? x : undefined;
    }, 10_000);
    expect(r).toMatchObject({ refund_reason: 'dispute' });
    expect((await passOf(o.orderId))[0]!.revoked_at).not.toBeNull();
    expect((await session(jar)).hasPass).toBe(false);
    await until(async () => (alarmsOf('payments/dispute', o.orderId).length > 0 ? true : undefined), 5_000);
    expect(alarms.filter((a) => a.code === 'payments/dispute')).toEqual([{ level: 'page', source: 'payments', code: 'payments/dispute', details: { orderId: o.orderId } }]);
  });
});

/**
 * SPEC-19 W13, W18 — `payments.order-changed` and the `pay` / `account` items over the fake Creem and the real event bus
 * (AC-15…AC-20, AC-27, AC-28, AC-32, NFR-3):
 * - paid (account without a nick) → one `paid` event, `pay:<season>:<id>:paid` + `account:<season>:setup` in the account's
 *   inbox, `accountNotice:'setup'` on the owner's order read only; with a nick → `pay` only and no notice;
 * - a legacy device (guest) order → `pay` in the guest's inbox;
 * - mismatch → `refund-started` (reason `mismatch`) then `refunded`; `refund.created` on a paid order → `refunded`;
 * - a replayed webhook → no second event, no second item; "all notifications" off → `pay` still created;
 * - mailbox after a purchase = the consent letter only (AC-18, AC-32);
 * - the subscriber failing once → retried, exactly one item (AC-19); the account row gone → no item, refund mail once (AC-20);
 * - 50 webhooks: commit → `pay` row p95 ≤ 3 s (NFR-3).
 * Orders are started through `POST /api/checkout` by signed-in accounts (SPEC-19 AC-22); the guest case is a legacy
 * device order (`legacyGuestOrder`: started by an account, the row moved to a guest).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startBackground } from '../../src/container';
import { notificationsOf, rightsOf } from '../../src/endpoints/deps';
import type { EventBus } from '../../src/events/bus';
import type { EventSubscriber, InternalEvent } from '../../src/events/ports';
import type { MailService } from '../../src/mail/ports';
import { passPurchaseConsentMailId } from '../../src/mail/templates/passPurchaseConsent';
import { passRefundAutoMailId } from '../../src/mail/templates/passRefundAuto';
import { createPayNotifSubscriber, type PayNotifDeps } from '../../src/notifications/payments';
import { ORDER_CHANGED_TOPIC, type OrderChangedPayload } from '../../src/payments/events';
import { signIn, type CookieJar } from '../support/authClient';
import { testEmail } from '../support/testEmail';
import {
  legacyGuestOrder,
  completedEvent,
  fakeKnobs,
  newJar,
  orderRows,
  payCheckout,
  paymentsHarness,
  postWebhook,
  recordingMail,
  refundEvent,
  resetCardTesting,
  resetFake,
  selectPass,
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
let bus: EventBus | undefined;
let mail: RecordingMail;
let savedMail: MailService | undefined;
const subjects: string[] = [];
const orderIds: string[] = [];
const events: { at: number; payload: OrderChangedPayload }[] = [];
/** Failures to inject into the next `create` calls of the subscriber (AC-19). */
let failNext = 0;
const P95_MS = 3_000;

const recorder: EventSubscriber = {
  key: 'test-order-changed',
  topic: ORDER_CHANGED_TOPIC,
  handle(e: InternalEvent) {
    events.push({ at: Date.now(), payload: e.payload as OrderChangedPayload });
  },
};

const track = (o: StartedOrder) => {
  subjects.push(o.subject);
  orderIds.push(o.orderId);
  return o;
};
const row = async (id: string) => (await orderRows(p.pool, { id }))[0]!;
const eventsOf = (orderId: string) => events.filter((e) => e.payload.orderId === orderId).map((e) => e.payload);
const notifs = async (subject: string) =>
  (await p.pool.query<{ key: string; kind: string; params: Record<string, unknown>; href: string }>('SELECT key, kind, params, href FROM notifications WHERE subject = $1 ORDER BY created_at, key', [subject])).rows;
/** Mails of the purchase flow of one order (sign-in codes are not about the order). */
const mailsAbout = (orderId: string) => mail.sent.filter((m) => m.id.includes(orderId) || m.text.includes(orderId));
const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * 0.95) - 1]!;

async function account(tag: string): Promise<{ jar: CookieJar; id: string; email: string }> {
  const jar = newJar();
  const email = testEmail(tag);
  expect((await signIn(p.h, p.redis, jar, email)).status).toBe(200);
  const id = await subjectOf(p.h, jar);
  subjects.push(id);
  return { jar, id, email };
}

async function pay(o: StartedOrder, done: (r: Record<string, unknown>) => boolean): Promise<Record<string, unknown>> {
  expect((await payCheckout(p.fake, o.checkoutId)).ok).toBe(true);
  const got = await until(async () => {
    const r = await row(o.orderId);
    return done(r) ? r : undefined;
  }, 15_000);
  expect(got, `order ${o.orderId} did not reach the expected state`).toBeDefined();
  return got!;
}

/** Waits until `subject` holds `n` items (or 5 s), then a short settle for anything extra. */
async function itemsOf(subject: string, n: number) {
  await until(async () => ((await notifs(subject)).length >= n ? true : undefined), 5_000);
  await new Promise((r) => setTimeout(r, 700));
  return notifs(subject);
}

beforeAll(async () => {
  p = await paymentsHarness();
  version = await selectPass(p.h);
  forwarder = await webhookForwarder(p.h);
  savedMail = p.h.deps.mail;
  const service = notificationsOf(p.h.deps).service;
  const subscriberDeps: PayNotifDeps = {
    service: {
      create: async (subject, item) => {
        if (failNext > 0) {
          failNext -= 1;
          throw new Error('injected failure');
        }
        return service.create(subject, item);
      },
    },
    accounts: rightsOf(p.h.deps).profiles,
    now: () => p.h.deps.clock.now(),
    alarm: { raise: (a) => p.h.deps.alarm.raise(a) },
    log: { warn: (f) => p.h.deps.log.warn(f) },
    retryDelaysMs: [100, 300, 900],
  };
  bus = await startBackground(p.h.deps, [recorder, createPayNotifSubscriber(async () => subscriberDeps)]);
}, 300_000);
beforeEach(async () => {
  failNext = 0;
  mail = recordingMail();
  p.h.deps.mail = mail as unknown as MailService;
  await resetFake(p.fake);
  await fakeKnobs(p.fake, { webhookUrl: forwarder.url });
  version = await selectPass(p.h);
});
afterAll(async () => {
  await bus?.stop();
  p.h.deps.mail = savedMail;
  await forwarder.close();
  await p.pool.query('DELETE FROM notifications WHERE subject = ANY($1::text[])', [subjects]);
  await p.pool.query('DELETE FROM notif_settings WHERE subject = ANY($1::text[])', [subjects]);
  await p.pool.query('DELETE FROM profiles WHERE subject_id = ANY($1::text[])', [subjects]);
  await p.pool.query('DELETE FROM payment_events WHERE order_id = ANY($1::uuid[])', [orderIds]);
  await p.pool.query('DELETE FROM passes WHERE grant_ref = ANY($1::text[])', [orderIds.map((id) => `creem:${id}`)]);
  await p.pool.query('DELETE FROM orders WHERE id = ANY($1::uuid[]) OR subject = ANY($2::text[])', [orderIds, subjects]);
  await p.close();
});

describe('payments.order-changed → pay / account items', { timeout: 120_000 }, () => {
  it('account without a nick: one paid event, pay + account items, accountNotice for the owner only, consent mail only (AC-15, AC-16, AC-18, AC-27, AC-28, AC-32)', async () => {
    const a = await account('oc-nonick');
    const o = track(await startOrder(p, version, a.email, a.jar));
    await pay(o, (r) => r.status === 'paid');
    const items = await itemsOf(a.id, 2);
    const evs = eventsOf(o.orderId);
    expect(evs).toHaveLength(1);
    const season = evs[0]!.season;
    expect(evs[0]).toMatchObject({ subject: a.id, accountId: a.id, orderId: o.orderId, change: 'paid' });
    expect(evs[0]).not.toHaveProperty('reason');
    expect(items).toEqual([
      { key: `account:${season}:setup`, kind: 'account', params: { action: 'setup' }, href: '/account/' },
      { key: `pay:${season}:${o.orderId}:paid`, kind: 'pay', params: { change: 'paid', orderId: o.orderId }, href: '/pass/' },
    ].sort((x, y) => x.key.localeCompare(y.key)));

    const mine = (await (await p.h.call(`/api/orders/${o.orderId}`, { jar: a.jar })).json()) as { value: Record<string, unknown> };
    expect(mine.value).toMatchObject({ status: 'paid', accountNotice: 'setup' });
    // Anyone else: the unchanged byte-identical not_found (SPEC-17 AC-26).
    const stranger = await account('oc-stranger');
    expect((await p.h.call(`/api/orders/${o.orderId}`, { jar: stranger.jar })).status).toBe(404);
    // Mail: only the consent letter, to the order's email (AC-18, AC-32).
    expect(mailsAbout(o.orderId)).toEqual([expect.objectContaining({ id: passPurchaseConsentMailId(o.orderId), to: a.email })]);

    // A nick saved later → the notice disappears by itself (AC-31).
    await p.pool.query(`INSERT INTO profiles (subject_id, nick, nick_key, settings, schedule, updated_at) VALUES ($1, $2, $2, '{}'::jsonb, '{}', now())`, [a.id, `oc${a.id.slice(0, 8)}`]);
    const after = (await (await p.h.call(`/api/orders/${o.orderId}`, { jar: a.jar })).json()) as { value: Record<string, unknown> };
    expect(after.value).not.toHaveProperty('accountNotice');
  });

  it('account with a nick → pay only, no accountNotice (AC-27)', async () => {
    const a = await account('oc-nick');
    await p.pool.query(`INSERT INTO profiles (subject_id, nick, nick_key, settings, schedule, updated_at) VALUES ($1, $2, $2, '{}'::jsonb, '{}', now())`, [a.id, `on${a.id.slice(0, 8)}`]);
    const o = track(await startOrder(p, version, a.email, a.jar));
    await pay(o, (r) => r.status === 'paid');
    const items = await itemsOf(a.id, 1);
    expect(items.map((i) => i.kind)).toEqual(['pay']);
    const mine = (await (await p.h.call(`/api/orders/${o.orderId}`, { jar: a.jar })).json()) as { value: Record<string, unknown> };
    expect(mine.value.status).toBe('paid');
    expect(mine.value).not.toHaveProperty('accountNotice');
  });

  it('a legacy device (guest) order → pay in the guest inbox, no account item, no notice (AC-16)', async () => {
    const o = track(await legacyGuestOrder(p, version, testEmail('oc-guest')));
    await pay(o, (r) => r.status === 'paid');
    const items = await itemsOf(o.subject, 1);
    expect(items.map((i) => i.kind)).toEqual(['pay']);
    expect(eventsOf(o.orderId)).toEqual([expect.objectContaining({ subject: o.subject, accountId: null, change: 'paid' })]);
    const mine = (await (await p.h.call(`/api/orders/${o.orderId}`, { jar: o.jar })).json()) as { value: Record<string, unknown> };
    expect(mine.value).not.toHaveProperty('accountNotice');
  });

  it('replayed webhook → no second event or item; refund.created → refunded event and item (AC-15, AC-16)', async () => {
    const a = await account('oc-replay');
    const o = track(await startOrder(p, version, a.email, a.jar));
    const paidRow = await pay(o, (r) => r.status === 'paid');
    await itemsOf(a.id, 2);
    const again = completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId });
    expect((await postWebhook(p.h, again)).status).toBe(200);
    expect((await postWebhook(p.h, again)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 1_500));
    expect(eventsOf(o.orderId)).toHaveLength(1);
    expect((await notifs(a.id)).filter((i) => i.kind === 'pay')).toHaveLength(1);

    const refund = refundEvent({ transactionId: String(paidRow.creem_transaction_id), orderId: o.orderId, checkoutId: o.checkoutId });
    expect((await postWebhook(p.h, refund)).status).toBe(200);
    expect((await postWebhook(p.h, refund)).status).toBe(200);
    const items = await itemsOf(a.id, 3);
    const changes = eventsOf(o.orderId).map((e) => e.change);
    expect(changes).toEqual(['paid', 'refunded']);
    expect(eventsOf(o.orderId)[1]).toMatchObject({ reason: 'merchant' });
    expect(items.filter((i) => i.kind === 'pay').map((i) => i.params.change).sort()).toEqual(['paid', 'refunded']);
  });

  it('mismatch → refund-started (mismatch) then refunded; all notifications off → pay still created (AC-15, AC-17)', async () => {
    const a = await account('oc-mismatch');
    await notificationsOf(p.h.deps).service.patchSettings(a.id, { enabled: false });
    version = await selectPass(p.h, { reset: false, amount: 500 });
    let o: StartedOrder;
    try {
      o = track(await startOrder(p, version, a.email, a.jar));
    } finally {
      version = await selectPass(p.h, { reset: false, amount: 700 });
    }
    await pay(o, (r) => r.status === 'refunded');
    await until(async () => (eventsOf(o.orderId).length >= 2 ? true : undefined), 5_000);
    const evs = eventsOf(o.orderId);
    expect(evs.map((e) => e.change)).toEqual(['refund-started', 'refunded']);
    expect(evs.every((e) => e.reason === 'mismatch')).toBe(true);
    const items = await itemsOf(a.id, 2);
    expect(items.map((i) => i.params.change).sort()).toEqual(['refund-started', 'refunded']);
    expect(items.find((i) => i.params.change === 'refund-started')?.params.reason).toBe('mismatch');
    expect(items.some((i) => i.kind === 'account')).toBe(false);
  });

  it('the subscriber failing once → retried, exactly one item (AC-19)', async () => {
    const a = await account('oc-retry');
    await p.pool.query(`INSERT INTO profiles (subject_id, nick, nick_key, settings, schedule, updated_at) VALUES ($1, $2, $2, '{}'::jsonb, '{}', now())`, [a.id, `or${a.id.slice(0, 8)}`]);
    failNext = 1;
    const o = track(await startOrder(p, version, a.email, a.jar));
    await pay(o, (r) => r.status === 'paid');
    const items = await itemsOf(a.id, 1);
    expect(failNext).toBe(0);
    expect(items.map((i) => i.key)).toEqual([`pay:${eventsOf(o.orderId)[0]!.season}:${o.orderId}:paid`]);
  });

  it('the account row gone before the webhook → no item, the refund mail once (AC-20)', async () => {
    const a = await account('oc-gone');
    const o = track(await startOrder(p, version, a.email, a.jar));
    await p.pool.query('DELETE FROM users WHERE id = $1::uuid', [a.id]);
    await pay(o, (r) => r.status === 'refunded');
    await until(async () => (eventsOf(o.orderId).length >= 2 ? true : undefined), 5_000);
    expect(eventsOf(o.orderId).map((e) => [e.change, e.reason])).toEqual([
      ['refund-started', 'account-deleted'],
      ['refunded', 'account-deleted'],
    ]);
    await new Promise((r) => setTimeout(r, 1_000));
    expect(await notifs(a.id)).toEqual([]);
    expect(mailsAbout(o.orderId).map((m) => m.id)).toEqual([passRefundAutoMailId(o.orderId)]);
  });

  it('50 webhooks: commit → pay row p95 ≤ 3 s (NFR-3)', async () => {
    const orders: StartedOrder[] = [];
    // 50 new accounts from one client would raise the card-testing guard (20 new-subject starts in 10 min → 1 start per
    // 10 min per client): this test measures the webhook path, so each start meets a lowered guard (as in other suites).
    for (let i = 0; i < 50; i += 1) {
      await resetCardTesting(p.h);
      orders.push(track(await startOrder(p, version, testEmail(`oc-lat-${i}`))));
    }
    const took = async (o: StartedOrder): Promise<number> => {
      expect((await postWebhook(p.h, completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId }))).status).toBe(200);
      const committed = Date.now();
      const done = await until(async () => ((await notifs(o.subject)).length > 0 ? Date.now() : undefined), 10_000, 25);
      return done === undefined ? Number.POSITIVE_INFINITY : done - committed;
    };
    const all: number[] = [];
    for (let i = 0; i < orders.length; i += 10) all.push(...(await Promise.all(orders.slice(i, i + 10).map(took))));
    expect(all).toHaveLength(50);
    expect(p95(all)).toBeLessThanOrEqual(P95_MS);
  });
});

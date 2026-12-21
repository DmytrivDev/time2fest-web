/**
 * SPEC-17 integration helpers: the fake Creem started by the test (`startFakeCreem({port:0})`), an auth harness whose
 * deps use it (`CREEM_API_KEY_TEST`, `CREEM_API_BASE`), the `site` pass product selected through the test products,
 * guests (a fresh cookie jar → a guest on the first write), the order rows of a test and a start body.
 */
import type { Deps } from '../../src/endpoints/types';
import { randomBytes } from 'node:crypto';
import { expect } from 'vitest';
import pg from 'pg';
import { createServer, type Server } from 'node:http';
import { FAKE_API_KEY, FAKE_PRODUCT_ID, FAKE_WEBHOOK_SECRET, startFakeCreem } from '../../../fakes/creem/server.mjs';
import { LEGAL_TEXT_VERSIONS } from '@time2fest/contracts';
import { creemSignature } from '../../src/payments/signature';
import { TEST_DOOR_ACTOR } from '../../src/clock';
import { payloadOf } from '../../src/container';
import { cardTestingOf, siteOf } from '../../src/endpoints/deps';
import { chooseProduct, toggle } from '../../src/site/service';
import { DEVICE_COOKIE } from '../../src/platform/device';
import { buildAuthHarness, CookieJar, signIn, writeProbe, type AuthHarness } from '../support/authClient';
import { testEmail } from '../support/testEmail';
import { ownRedis } from './helpers';

export { FAKE_PRODUCT_ID, FAKE_WEBHOOK_SECRET };
export const PASS_CENTS = 700;
const REASON = 'spec-17 payments test';

export interface FakeCreem {
  url: string;
  close(): Promise<void>;
}

export interface PaymentsHarness {
  h: AuthHarness;
  fake: FakeCreem;
  pool: pg.Pool;
  redis: ReturnType<typeof ownRedis>;
  close(): Promise<void>;
}

/** Starts the fake and an auth harness pointed at it (the Creem env is set before the deps are built). */
export async function paymentsHarness(prepare?: (deps: Deps) => void): Promise<PaymentsHarness> {
  const fake = (await startFakeCreem({ port: 0 })) as FakeCreem;
  const saved = { key: process.env.CREEM_API_KEY_TEST, base: process.env.CREEM_API_BASE, hook: process.env.CREEM_WEBHOOK_SECRET_TEST };
  process.env.CREEM_API_KEY_TEST = FAKE_API_KEY;
  process.env.CREEM_API_BASE = fake.url;
  process.env.CREEM_WEBHOOK_SECRET_TEST = FAKE_WEBHOOK_SECRET;
  const redis = ownRedis();
  const h = await buildAuthHarness(redis, prepare);
  process.env.CREEM_API_KEY_TEST = saved.key;
  process.env.CREEM_API_BASE = saved.base;
  process.env.CREEM_WEBHOOK_SECRET_TEST = saved.hook;
  if (saved.key === undefined) delete process.env.CREEM_API_KEY_TEST;
  if (saved.base === undefined) delete process.env.CREEM_API_BASE;
  if (saved.hook === undefined) delete process.env.CREEM_WEBHOOK_SECRET_TEST;
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 4 });
  return {
    h,
    fake,
    pool,
    redis,
    async close() {
      await siteOf(h.deps).resetForTests?.();
      await pool.end();
      await fake.close();
      await redis.close();
      await (await payloadOf(h.deps)()).destroy().catch(() => undefined);
    },
  };
}

/** Resets the fake's state, knobs and request ring. */
export async function resetFake(fake: FakeCreem): Promise<void> {
  await fetch(`${fake.url}/_control/reset`, { method: 'POST' });
}

/** Sets fake knobs (`down`, `status429`, …). */
export async function fakeKnobs(fake: FakeCreem, knobs: Record<string, unknown>): Promise<void> {
  await fetch(`${fake.url}/_control/creem`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(knobs) });
}

export interface FakeRequest {
  method: string;
  path: string;
  body?: Record<string, unknown>;
}

/** The fake's request ring (REST only), oldest first. */
export async function fakeRequests(fake: FakeCreem): Promise<FakeRequest[]> {
  return ((await (await fetch(`${fake.url}/_control/requests`)).json()) as FakeRequest[]).filter((r) => typeof r.path === 'string' && r.path.startsWith('/v1/'));
}

/** Site record back to defaults, the fake pass product listed and selected (`priceVersion` 1 after a reset). */
export async function selectPass(h: AuthHarness, opts: { reset?: boolean; amount?: number } = {}): Promise<number> {
  const site = siteOf(h.deps);
  if (opts.reset !== false) await site.resetForTests?.();
  site.testProducts?.set([{ id: FAKE_PRODUCT_ID, key: 'pass', price: { amount: opts.amount ?? PASS_CENTS, currency: 'USD' } }]);
  const r = await chooseProduct(site, null, TEST_DOOR_ACTOR, { key: 'pass', productId: FAKE_PRODUCT_ID, reason: REASON });
  if (!r.ok) throw new Error(`select pass: ${r.reason}`);
  return (await site.store.read()).productSelections.pass?.priceVersion ?? 0;
}

/** Turns a site switch on or off (manual). */
export async function setSwitch(h: AuthHarness, key: 'payments' | 'pass', value: boolean): Promise<void> {
  const r = await toggle(siteOf(h.deps), null, TEST_DOOR_ACTOR, { key, value, reason: REASON }, 'manual');
  if (!r.ok) throw new Error(`switch ${key}: ${r.reason}`);
}

export const newJar = () => new CookieJar();
export const clientId = () => `c-${randomBytes(6).toString('hex')}`;

/** A valid start body (consent of the newest text version known to the server). */
export function startBody(priceVersion: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    product: { kind: 'pass' },
    returnPath: '/uk/pass',
    clientId: clientId(),
    priceVersion,
    consent: { age18: true, immediateSupply: true, textVersion: LEGAL_TEXT_VERSIONS.at(-1)! },
    locale: 'uk',
    ...over,
  };
}

/** Order rows by subject or id (raw columns). */
export async function orderRows(pool: pg.Pool, where: { subject?: string; id?: string }): Promise<Record<string, unknown>[]> {
  if (where.id !== undefined) return (await pool.query('SELECT * FROM orders WHERE id = $1::uuid', [where.id])).rows;
  return (await pool.query('SELECT * FROM orders WHERE subject = $1 ORDER BY created_at', [where.subject])).rows;
}

const BASE_URL = 'http://127.0.0.1:3000';

/** `POST /api/webhooks/creem` with exactly `raw`; signed with the fake secret unless `signature` is given (`null` = no header). */
export async function postWebhook(h: AuthHarness, raw: string | Uint8Array, opts: { signature?: string | null; ip?: string } = {}): Promise<Response> {
  const bytes = typeof raw === 'string' ? Buffer.from(raw, 'utf8') : Buffer.from(raw);
  const sig = opts.signature === undefined ? creemSignature(bytes, FAKE_WEBHOOK_SECRET) : opts.signature;
  return h.dispatch(
    new Request(`${BASE_URL}/api/webhooks/creem`, {
      method: 'POST',
      body: bytes,
      headers: {
        'content-type': 'application/json',
        // A server-to-server call through the edge: no Origin, no cookie.
        'x-t2f-edge': String(h.deps.env.vars.T2F_EDGE_SECRET),
        'x-t2f-client': `${opts.ip ?? '203.0.113.50'};Creem`,
        ...(sig === null ? {} : { 'creem-signature': sig }),
      },
    }),
  );
}

/** A loopback HTTP server handing every request to the in-process dispatcher: the fake's `webhookUrl`. */
export async function webhookForwarder(h: AuthHarness): Promise<{ url: string; close(): Promise<void> }> {
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const sig = req.headers['creem-signature'];
      void postWebhook(h, Buffer.concat(chunks), { signature: typeof sig === 'string' ? sig : null }).then(
        async (r) => {
          res.writeHead(r.status, { 'content-type': 'application/json' });
          res.end(await r.text());
        },
        () => {
          res.writeHead(500);
          res.end();
        },
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr !== null ? addr.port : 0;
  return { url: `http://127.0.0.1:${port}/api/webhooks/creem`, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

/** Pays the fake checkout (test card); the fake then delivers `checkout.completed` to its `webhookUrl`. */
export async function payCheckout(fake: FakeCreem, checkoutId: string): Promise<{ ok: boolean; transactionId?: string }> {
  const res = await fetch(`${fake.url}/_control/creem/pay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ checkoutId }) });
  return (await res.json()) as { ok: boolean; transactionId?: string };
}

export interface FakeDelivery {
  eventId: string;
  eventType: string;
  status: number;
  kind: string;
}

/** The fake's webhook deliveries (ring entries `direction: 'webhook'`), oldest first. */
export async function fakeDeliveries(fake: FakeCreem): Promise<FakeDelivery[]> {
  const ring = (await (await fetch(`${fake.url}/_control/requests`)).json()) as (FakeDelivery & { direction?: string })[];
  return ring.filter((r) => r.direction === 'webhook');
}

export interface CompletedInput {
  orderId: string | null;
  checkoutId: string;
  eventId?: string;
  amount?: number;
  currency?: string;
  productId?: string;
  createdAt?: number;
  email?: string;
  metadataOrderId?: string | null;
}

/** A synthetic `checkout.completed` body (the exact bytes the test controls), shaped like the fake's. */
export function completedEvent(input: CompletedInput): string {
  const amount = input.amount ?? PASS_CENTS;
  const productId = input.productId ?? FAKE_PRODUCT_ID;
  const metaId = input.metadataOrderId === undefined ? input.orderId : input.metadataOrderId;
  return JSON.stringify({
    id: input.eventId ?? `evt_${randomBytes(8).toString('hex')}`,
    eventType: 'checkout.completed',
    created_at: input.createdAt ?? Date.now(),
    object: {
      id: input.checkoutId,
      object: 'checkout',
      request_id: input.orderId,
      order: {
        object: 'order',
        id: `ord_${randomBytes(6).toString('hex')}`,
        customer: 'cust_synthetic',
        product: productId,
        amount,
        currency: input.currency ?? 'USD',
        amount_paid: amount,
        status: 'paid',
        type: 'onetime',
        transaction: `tran_${randomBytes(6).toString('hex')}`,
        mode: 'test',
      },
      product: { id: productId, object: 'product', price: amount, currency: 'USD' },
      units: 1,
      customer: { id: 'cust_synthetic', object: 'customer', email: input.email ?? 'buyer@example.test' },
      custom_fields: [],
      status: 'completed',
      metadata: metaId === null ? null : { orderId: metaId },
      mode: 'test',
    },
  });
}

export interface RefundEventInput {
  type?: 'refund.created' | 'dispute.created';
  transactionId: string;
  /** The order id carried as the checkout's `request_id` (`null` = absent: found by the transaction id). */
  orderId?: string | null;
  checkoutId?: string;
  eventId?: string;
  createdAt?: number;
  amount?: number;
}

/** A synthetic `refund.created` / `dispute.created` body shaped like the fake's (transaction + checkout + order). */
export function refundEvent(input: RefundEventInput): string {
  const type = input.type ?? 'refund.created';
  const amount = input.amount ?? PASS_CENTS;
  const checkout =
    input.checkoutId === undefined
      ? null
      : { id: input.checkoutId, object: 'checkout', request_id: input.orderId ?? null, product: FAKE_PRODUCT_ID, units: 1, custom_fields: [], status: 'completed', metadata: input.orderId ? { orderId: input.orderId } : null, mode: 'test' };
  const transaction = { id: input.transactionId, object: 'transaction', amount, currency: 'USD', status: type === 'refund.created' ? 'refunded' : 'chargedBack', mode: 'test' };
  const object =
    type === 'refund.created'
      ? { id: `ref_${randomBytes(6).toString('hex')}`, object: 'refund', status: 'succeeded', refund_amount: amount, refund_currency: 'USD', reason: 'requested_by_customer', transaction, checkout, created_at: Date.now(), mode: 'test' }
      : { id: `disp_${randomBytes(6).toString('hex')}`, object: 'dispute', amount, currency: 'USD', transaction, checkout, created_at: Date.now(), mode: 'test' };
  return JSON.stringify({ id: input.eventId ?? `evt_${randomBytes(8).toString('hex')}`, eventType: type, created_at: input.createdAt ?? Date.now(), object });
}

/** A recording mail service (the fake SMTP of the payments tests): `mode` decides each send's answer. */
export interface RecordingMail {
  sent: { id: string; to: string; subject: string; text: string; class: string }[];
  mode: 'ok' | 'down' | 'ceiling';
  attempts: number;
  send(msg: { id: string; to: string; subject: string; text: string; class: string }): Promise<{ ok: true; provider: string } | { ok: false; reason: 'unavailable' }>;
}

export function recordingMail(): RecordingMail {
  const m: RecordingMail = {
    sent: [],
    mode: 'ok',
    attempts: 0,
    async send(msg) {
      m.attempts += 1;
      if (m.mode !== 'ok') return { ok: false, reason: 'unavailable' };
      m.sent.push({ id: msg.id, to: msg.to, subject: msg.subject, text: msg.text, class: msg.class });
      return { ok: true, provider: 'primary' };
    },
  };
  return m;
}

/** Inbox rows by provider event id, business key or order id. */
export async function inboxRows(pool: pg.Pool, where: { eventId?: string; orderId?: string; businessKey?: string }): Promise<Record<string, unknown>[]> {
  if (where.eventId !== undefined) return (await pool.query('SELECT * FROM payment_events WHERE provider_event_id = $1', [where.eventId])).rows;
  if (where.businessKey !== undefined) return (await pool.query('SELECT * FROM payment_events WHERE business_key = $1 ORDER BY received_at, provider_event_id', [where.businessKey])).rows;
  return (await pool.query('SELECT * FROM payment_events WHERE order_id = $1::uuid ORDER BY received_at', [where.orderId])).rows;
}

export interface StartedOrder {
  orderId: string;
  checkoutId: string;
  subject: string;
  device: string;
  email: string;
  jar: CookieJar;
}

/**
 * Forgets the per-client start rows `checkout-start-ip` / `checkout-start-ip-day` (S17-01): every test request comes
 * from the same client, so suites that start many orders sweep them first.
 */
export async function resetStartIpLimits(h: AuthHarness): Promise<void> {
  await h.deps.redis.deleteByPrefix('rl:checkout-start-ip');
}

/** Lowers the card-testing guard a suite of many new guests may have raised (it stays up for an hour otherwise). */
export async function resetCardTesting(h: AuthHarness): Promise<void> {
  await cardTestingOf(h.deps).reset();
  await h.deps.redis.deleteByPrefix('rl:checkout-start-tight:');
}

/**
 * A signed-in account for `jar` (SPEC-19 AC-22: only an account with a verified email may start): a jar without an
 * account is signed in by code as `email` (a guest in the jar is merged into it, as in the checkout card).
 */
export async function signedInJar(p: PaymentsHarness, email: string, jar: CookieJar = new CookieJar()): Promise<CookieJar> {
  if ((await sessionUser(p.h, jar)) !== null) return jar;
  const res = await signIn(p.h, p.redis, jar, email);
  if (res.status !== 200) throw new Error(`sign-in: ${res.status}`);
  return jar;
}

async function sessionUser(h: AuthHarness, jar: CookieJar): Promise<string | null> {
  if (jar.header() === undefined) return null;
  const res = await h.call('/api/auth/get-session', { jar });
  return ((await res.json()) as { value?: { user: { id: string } | null } }).value?.user?.id ?? null;
}

/**
 * A `pending` order through `POST /api/checkout` by a signed-in account with its Creem checkout id. `jar` without an
 * account (or absent) is signed in as `email` first; a signed-in `jar` keeps its account, whose email is the order's.
 */
export async function startOrder(p: PaymentsHarness, priceVersion: number, email: string, jar: CookieJar = new CookieJar()): Promise<StartedOrder> {
  await resetStartIpLimits(p.h);
  await signedInJar(p, email, jar);
  const res = await p.h.call('/api/checkout', { body: startBody(priceVersion), jar });
  const json = (await res.json()) as { ok: boolean; value?: { order: { id: string } }; error?: unknown };
  if (!json.ok || json.value === undefined) throw new Error(`start: ${res.status} ${JSON.stringify(json.error)}`);
  const orderId = json.value.order.id;
  const row = (await orderRows(p.pool, { id: orderId }))[0]!;
  return { orderId, checkoutId: String(row.creem_checkout_id), subject: String(row.subject), device: String(row.device_id), email: String(row.email), jar };
}

/**
 * A legacy SPEC-17 guest order (bought before SPEC-19 without sign-in): the start can no longer make one, so a
 * throwaway account signed in as `email` starts it (the fake's checkout carries `email`), then the account's address is
 * renamed away and the row is moved to the guest of `jar` (subject, device, no account) — what an earlier guest start
 * left in the table. `email` must not belong to an account yet.
 */
export async function legacyGuestOrder(p: PaymentsHarness, priceVersion: number, email: string, jar: CookieJar = new CookieJar()): Promise<StartedOrder> {
  expect((await writeProbe(p.h, { jar })).status).toBeLessThan(300);
  const guest = await subjectOf(p.h, jar);
  const device = jar.get(DEVICE_COOKIE);
  if (device === undefined) throw new Error('legacy guest order: no device cookie');
  const starter = await startOrder(p, priceVersion, email);
  await p.pool.query('UPDATE users SET email = $2 WHERE id::text = $1', [starter.subject, testEmail('legacy-starter')]);
  await p.pool.query('UPDATE orders SET subject = $2, account_id = NULL, device_id = $3 WHERE id = $1', [starter.orderId, guest, device]);
  return { ...starter, subject: guest, device, email, jar };
}

/** Polls until `read` returns a value or `ms` passes. */
export async function until<T>(read: () => Promise<T | undefined>, ms: number, step = 25): Promise<T | undefined> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (v !== undefined) return v;
    if (Date.now() >= end) return undefined;
    await new Promise((r) => setTimeout(r, step));
  }
}

/** The subject of a jar (`get-session`): the account id when signed in, else the guest id. */
export async function subjectOf(h: AuthHarness, jar: CookieJar): Promise<string> {
  const res = await h.call('/api/auth/get-session', { jar });
  const v = ((await res.json()) as { value: { user: { id: string } | null; guestId: string } }).value;
  return v.user?.id ?? v.guestId;
}

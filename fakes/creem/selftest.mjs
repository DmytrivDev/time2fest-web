// @ts-check
/** Self-test of the fake Creem (SPEC-17 AC-44): `node --test fakes/creem/selftest.mjs`. */
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { FAKE_API_KEY, FAKE_PRODUCT_ID, FAKE_WEBHOOK_SECRET, redirectSignature, startFakeCreem } from './server.mjs';

const H = { 'x-api-key': FAKE_API_KEY, 'content-type': 'application/json' };

/** @type {{ url: string, close: () => Promise<void> }} */ let fake;
/** @type {import('node:http').Server} */ let receiver;
let receiverUrl = '';
/** @type {{ raw: string, sig: string }[]} */ let received = [];
/** Status codes the receiver answers with, in order; 200 afterwards. */
/** @type {number[]} */ let script = [];

const api = (/** @type {string} */ path, /** @type {any} */ body) =>
  fetch(`${fake.url}${path}`, body === undefined ? { headers: H } : { method: 'POST', headers: H, body: JSON.stringify(body) });
const control = (/** @type {string} */ sub, /** @type {any} */ body) =>
  fetch(`${fake.url}/_control/creem${sub}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
const until = async (/** @type {() => boolean} */ cond, ms = 4000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) assert.fail('timed out waiting');
    await new Promise((r) => setTimeout(r, 10));
  }
};
const verify = (/** @type {{ raw: string, sig: string }} */ m) =>
  createHmac('sha256', FAKE_WEBHOOK_SECRET).update(m.raw).digest('hex') === m.sig;

async function checkout(/** @type {string} */ requestId = 'ord_1') {
  const r = await api('/v1/checkouts', { product_id: FAKE_PRODUCT_ID, request_id: requestId, success_url: 'https://t2f.test/pass?order=' + requestId, metadata: { orderId: requestId }, customer: { email: 'buyer@example.test' } });
  assert.equal(r.status, 200);
  return /** @type {any} */ (await r.json());
}
const payNoRedirect = (/** @type {string} */ id, card = '4111 1111 1111 1111') =>
  fetch(`${fake.url}/pay/${id}`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ card, email: 'buyer@example.test' }) });

before(async () => {
  receiver = createServer(async (req, res) => {
    /** @type {Buffer[]} */
    const chunks = [];
    for await (const c of req) chunks.push(/** @type {Buffer} */ (c));
    received.push({ raw: Buffer.concat(chunks).toString('utf8'), sig: String(req.headers['creem-signature']) });
    res.writeHead(script.shift() ?? 200).end();
  });
  await new Promise((r) => receiver.listen(0, '127.0.0.1', () => r(undefined)));
  receiverUrl = `http://127.0.0.1:${/** @type {any} */ (receiver.address()).port}/hook`;
  fake = await startFakeCreem({ port: 0, webhookUrl: receiverUrl });
});
after(async () => {
  await fake.close();
  receiver.closeAllConnections();
  await new Promise((r) => receiver.close(() => r(undefined)));
});
beforeEach(async () => {
  await fetch(`${fake.url}/_control/reset`, { method: 'POST' });
  received = [];
  script = [];
});

describe('fake Creem', () => {
  it('auth: 401 without a key, 403 with a wrong one; error body shape', async () => {
    const a = await fetch(`${fake.url}/v1/products/${FAKE_PRODUCT_ID}`);
    assert.equal(a.status, 401);
    const b = await fetch(`${fake.url}/v1/products/${FAKE_PRODUCT_ID}`, { headers: { 'x-api-key': 'creem_test_wrong' } });
    assert.equal(b.status, 403);
    const body = /** @type {any} */ (await b.json());
    assert.deepEqual(Object.keys(body).sort(), ['error', 'message', 'status', 'timestamp', 'trace_id']);
    assert.ok(Array.isArray(body.message));
  });

  it('product: seeded $7 USD one-time inclusive; 404 for unknown; EUR and archived variants by control', async () => {
    const p = /** @type {any} */ (await (await api(`/v1/products/${FAKE_PRODUCT_ID}`)).json());
    assert.deepEqual([p.price, p.currency, p.billing_type, p.tax_mode, p.status], [700, 'USD', 'onetime', 'inclusive', 'active']);
    assert.equal((await api('/v1/products/prod_nope')).status, 404);
    await control('', { product: { currency: 'EUR' } });
    assert.equal(/** @type {any} */ (await (await api(`/v1/products/${FAKE_PRODUCT_ID}`)).json()).currency, 'EUR');
    await control('', { product: { status: 'archived' } });
    const r = await api('/v1/checkouts', { product_id: FAKE_PRODUCT_ID });
    assert.equal(r.status, 400);
  });

  it('checkout validation: product_id required, unknown product', async () => {
    assert.equal((await api('/v1/checkouts', {})).status, 400);
    assert.equal((await api('/v1/checkouts', { product_id: 'prod_nope' })).status, 400);
  });

  it('purchase: signed checkout.completed, signed redirect, reconciliation reads', async () => {
    const c = await checkout('ord_1');
    assert.equal(c.status, 'pending');
    assert.equal(c.checkout_url, `${fake.url}/pay/${c.id}`);
    assert.match(await (await fetch(c.checkout_url)).text(), /Fake Creem checkout/);

    const res = await payNoRedirect(c.id);
    assert.equal(res.status, 302);
    const loc = new URL(/** @type {string} */ (res.headers.get('location')));
    assert.equal(loc.origin + loc.pathname, 'https://t2f.test/pass');
    const q = [...loc.searchParams.entries()];
    assert.deepEqual(q.map(([k]) => k), ['order', 'checkout_id', 'order_id', 'customer_id', 'product_id', 'request_id', 'signature']);
    const signed = q.slice(1, -1);
    assert.equal(q.at(-1)?.[1], redirectSignature(signed, FAKE_API_KEY));

    await until(() => received.length === 1);
    const m = /** @type {{ raw: string, sig: string }} */ (received[0]);
    assert.ok(verify(m), 'HMAC-SHA256 hex over the raw bytes');
    const ev = JSON.parse(m.raw);
    assert.equal(ev.eventType, 'checkout.completed');
    assert.match(ev.id, /^evt_/);
    assert.equal(ev.object.request_id, 'ord_1');
    assert.deepEqual(ev.object.metadata, { orderId: 'ord_1' });
    assert.equal(ev.object.order.type, 'onetime');
    assert.equal(m.raw, JSON.stringify(ev), 'compact JSON');

    const got = /** @type {any} */ (await (await api(`/v1/checkouts?checkout_id=${c.id}`)).json());
    assert.equal(got.status, 'completed');
    assert.equal(got.order.id, ev.object.order.id);
    const tx = /** @type {any} */ (await (await api(`/v1/transactions?transaction_id=${ev.object.order.transaction}`)).json());
    assert.deepEqual([tx.status, tx.amount_paid, tx.type, typeof tx.created_at], ['paid', 700, 'payment', 'number']);
    const page = /** @type {any} */ (await (await api('/v1/transactions/search?created_after=2020-01-01&page_size=10')).json());
    assert.equal(page.items.length, 1);
    assert.equal(page.pagination.total_records, 1);
  });

  it('request_id first: the redirect order follows the knob', async () => {
    await control('', { requestIdFirst: true });
    const c = await checkout('ord_r');
    const res = await payNoRedirect(c.id);
    const keys = [...new URL(/** @type {string} */ (res.headers.get('location'))).searchParams.keys()];
    assert.deepEqual(keys, ['order', 'request_id', 'checkout_id', 'order_id', 'customer_id', 'product_id', 'signature']);
  });

  it('declined card: no event, checkout stays pending', async () => {
    const c = await checkout();
    const res = await payNoRedirect(c.id, '4507 9900 0000 0028');
    assert.equal(res.status, 402);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(received.length, 0);
    assert.equal(/** @type {any} */ (await (await api(`/v1/checkouts?checkout_id=${c.id}`)).json()).status, 'pending');
  });

  it('search: pagination and filters', async () => {
    for (let i = 0; i < 3; i++) await control('/pay', { checkoutId: (await checkout(`ord_${i}`)).id });
    const p1 = /** @type {any} */ (await (await api('/v1/transactions/search?page_size=2&page_number=1')).json());
    assert.equal(p1.items.length, 2);
    assert.deepEqual([p1.pagination.total_pages, p1.pagination.next_page], [2, 2]);
    const p2 = /** @type {any} */ (await (await api('/v1/transactions/search?page_size=2&page_number=2')).json());
    assert.deepEqual([p2.items.length, p2.pagination.next_page], [1, null]);
    const none = /** @type {any} */ (await (await api('/v1/transactions/search?created_before=2020-01-01')).json());
    assert.equal(none.items.length, 0);
    assert.equal((await api('/v1/transactions/search?created_after=garbage')).status, 400);
  });

  it('retry schedule (compressed): same event id, attempts recorded in the ring', async () => {
    await control('', { timeScale: 60_000 });
    script = [500, 500];
    await control('/pay', { checkoutId: (await checkout()).id });
    await until(() => received.length === 3);
    const ids = received.map((m) => JSON.parse(m.raw).id);
    assert.equal(new Set(ids).size, 1);
    assert.ok(received.every(verify));
    const ring = /** @type {any[]} */ (await (await fetch(`${fake.url}/_control/requests`)).json());
    const hooks = ring.filter((e) => e.direction === 'webhook');
    assert.deepEqual(hooks.map((e) => [e.attempt, e.status]), [[1, 500], [2, 500], [3, 200]]);
  });

  it('resend: new event id, same object; redeliver: same id and bytes; duplicate knob', async () => {
    await control('/pay', { checkoutId: (await checkout()).id });
    await until(() => received.length === 1);
    const first = JSON.parse(/** @type {any} */ (received[0]).raw);
    await control('/resend', { eventId: first.id });
    await until(() => received.length === 2);
    const second = JSON.parse(/** @type {any} */ (received[1]).raw);
    assert.notEqual(second.id, first.id);
    assert.deepEqual(second.object, first.object);
    await control('/redeliver', { eventId: first.id });
    await until(() => received.length === 3);
    assert.equal(/** @type {any} */ (received[2]).raw, /** @type {any} */ (received[0]).raw);
    await control('', { duplicate: true });
    await control('/pay', { checkoutId: (await checkout('ord_d')).id });
    await until(() => received.length === 5);
    assert.equal(/** @type {any} */ (received[3]).raw, /** @type {any} */ (received[4]).raw);
  });

  it('reorder: held events leave in reverse order once the knob is cleared', async () => {
    await control('', { reorder: true });
    const c = await checkout();
    await control('/pay', { checkoutId: c.id });
    const tx = /** @type {any} */ ((/** @type {any} */ (await (await api('/v1/transactions/search')).json())).items[0]);
    await control('/refund-dashboard', { transactionId: tx.id });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(received.length, 0);
    await control('', { reorder: false });
    await until(() => received.length === 2);
    assert.deepEqual(received.map((m) => JSON.parse(m.raw).eventType), ['refund.created', 'checkout.completed']);
  });

  it('refund: full refund emits refund.created; pending waits for settle; failed does nothing', async () => {
    await control('/pay', { checkoutId: (await checkout()).id });
    await until(() => received.length === 1);
    const tx = /** @type {any} */ ((/** @type {any} */ (await (await api('/v1/transactions/search')).json())).items[0]);

    await control('', { refundMode: 'failed' });
    assert.equal(/** @type {any} */ (await (await api('/v1/refunds', { transaction_id: tx.id })).json()).status, 'failed');
    await control('', { refundMode: 'pending' });
    assert.equal(/** @type {any} */ (await (await api('/v1/refunds', { transaction_id: tx.id })).json()).status, 'pending');
    assert.equal(received.length, 1);
    await control('/refund-settle', {});
    await until(() => received.length === 2);
    const ev = JSON.parse(/** @type {any} */ (received[1]).raw);
    assert.equal(ev.eventType, 'refund.created');
    assert.equal(ev.object.status, 'succeeded');
    assert.equal(ev.object.checkout.request_id, 'ord_1');
    assert.equal(/** @type {any} */ (await (await api(`/v1/transactions?transaction_id=${tx.id}`)).json()).status, 'refunded');
    assert.equal((await api('/v1/refunds', { transaction_id: tx.id })).status, 400);
  });

  it('dispute emits dispute.created; the transaction filter accepts "chargeback"', async () => {
    await control('/pay', { checkoutId: (await checkout()).id });
    await until(() => received.length === 1);
    const tx = /** @type {any} */ ((/** @type {any} */ (await (await api('/v1/transactions/search')).json())).items[0]);
    await control('/dispute', { transactionId: tx.id });
    await until(() => received.length === 2);
    const ev = JSON.parse(/** @type {any} */ (received[1]).raw);
    assert.equal(ev.eventType, 'dispute.created');
    assert.equal(ev.object.transaction.status, 'chargeback');
    assert.equal(/** @type {any} */ (await (await api('/v1/transactions/search?status=chargeback')).json()).items.length, 1);
  });

  it('down, 429 and slow knobs; expire', async () => {
    await control('', { down: true });
    assert.equal((await api(`/v1/products/${FAKE_PRODUCT_ID}`)).status, 503);
    await control('', { down: false, status429: true });
    const r = await api(`/v1/products/${FAKE_PRODUCT_ID}`);
    assert.equal(r.status, 429);
    assert.equal(r.headers.get('retry-after'), '1');
    await control('', { status429: false, slowMs: 150 });
    const t0 = Date.now();
    assert.equal((await api(`/v1/products/${FAKE_PRODUCT_ID}`)).status, 200);
    assert.ok(Date.now() - t0 >= 140);
    await control('', { slowMs: 0 });
    const c = await checkout();
    await control('/expire', { checkoutId: c.id });
    assert.equal((await payNoRedirect(c.id)).status, 410);
    assert.equal(/** @type {any} */ (await (await api(`/v1/checkouts?checkout_id=${c.id}`)).json()).status, 'expired');
  });

  it('ring redacts e-mail; the webhook body shape matches the synthetic fixture', async () => {
    await control('/pay', { checkoutId: (await checkout()).id });
    await until(() => received.length === 1);
    const ring = JSON.stringify(await (await fetch(`${fake.url}/_control/requests`)).json());
    assert.ok(!ring.includes('buyer@example.test'));
    assert.ok(ring.includes('[redacted]'));

    const fixture = JSON.parse(readFileSync(new URL('./fixtures/checkout-completed.synthetic.json', import.meta.url), 'utf8'));
    const ev = JSON.parse(/** @type {any} */ (received[0]).raw);
    /** @type {(v: any) => any} */
    const shape = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort().map(([k, x]) => [k, shape(x)])) : Array.isArray(v) ? [] : typeof v === 'string' && v === null ? 'null' : v === null ? 'null' : typeof v);
    assert.deepEqual(shape(ev), shape(fixture));
  });
});

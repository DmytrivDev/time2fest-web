// @ts-check
/**
 * Fake Creem (SPEC-17 AC-44) for tests and the load run: the REST surface our server uses, a hosted payment page
 * with Creem test cards, and the signed webhook sender with Creem's retry schedule. `node:http` and `node:crypto`
 * only, no dependencies. Behaviour follows docs/research_notes/payments-mor/2026-11-30-creem-api-spec17.md; points
 * the note marks "not documented" are assumptions and say so below.
 * Not declared in `docker-compose.yml`: tests and the runner start it (`startFakeCreem({ port: 0, ... })`).
 * Keys are literal fakes only (`creem_test_fake...`, `whsec_fake...`); nothing here talks to the real Creem.
 */
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const RING = 100;
const MAX_ATTEMPTS = 5;
/** Delays before attempts 2..5 (docs: 30 s, 5 min, 30 min, 6 h); divided by `timeScale`. */
const RETRY_MS = [30_000, 300_000, 1_800_000, 21_600_000];
const DELIVERY_TIMEOUT_MS = 15_000;
const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
export const FAKE_API_KEY = 'creem_test_fake_api_key';
export const FAKE_WEBHOOK_SECRET = 'whsec_fake_webhook_secret';
export const FAKE_PRODUCT_ID = 'prod_fake_pass';
/** SPEC-27: the Streamer Pass product. */
export const FAKE_STREAMER_PRODUCT_ID = 'prod_fake_streamer';
/** Test cards (docs, Test Mode): the first succeeds, the others decline and send no event. */
const CARDS = {
  '4111111111111111': { ok: true },
  '4507990000000028': { ok: false, message: 'Your card was declined.' },
  '4507990000000010': { ok: false, message: 'Your card has insufficient funds.' },
  '4507990000000044': { ok: false, message: 'Your card security code is incorrect.' },
};

/** @param {string} prefix */
function newId(prefix) {
  const bytes = randomBytes(22);
  let s = '';
  for (const b of bytes) s += BASE62[b % 62];
  return `${prefix}_${s}`;
}

const iso = (/** @type {number} */ ms) => new Date(ms).toISOString();

/** @returns {Record<string, any>} */
function defaultKnobs() {
  return {
    down: false,
    slowMs: 0,
    status429: false,
    /** Every REST call answers this HTTP status (e.g. 500, 403, 400) while set; `null` = normal. */
    /** @type {number | null} */
    forceStatus: null,
    /** `succeeded` | `pending` | `failed` | `down` */
    refundMode: 'succeeded',
    timeScale: 1,
    /** @type {string | null} */
    webhookUrl: null,
    reorder: false,
    duplicate: false,
    /** Put `request_id` first in the redirect (the TS example of the docs lists it first). */
    requestIdFirst: false,
  };
}

/** Replaces e-mail values in a parsed JSON value or a form-encoded string, for the request ring. */
/** @returns {any} */
function redact(/** @type {any} */ v) {
  if (typeof v === 'string') return v.replace(/(^|&)(email)=[^&]*/g, '$1$2=[redacted]');
  if (Array.isArray(v)) return v.map(redact);
  if (v && typeof v === 'object') {
    /** @type {Record<string, any>} */
    const out = {};
    for (const [k, val] of Object.entries(v)) out[k] = /email/i.test(k) && typeof val === 'string' ? '[redacted]' : redact(val);
    return out;
  }
  return v;
}

/** @param {import('node:http').IncomingMessage} req */
async function readRaw(req) {
  /** @type {Buffer[]} */
  const chunks = [];
  for await (const c of req) chunks.push(/** @type {Buffer} */ (c));
  return Buffer.concat(chunks).toString('utf8');
}

/** @param {string} raw */
function tryJson(raw) {
  if (raw === '') return {};
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 * @param {Record<string, string>} [headers]
 */
function sendJson(res, status, body, headers = {}) {
  const json = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(json), ...headers });
  res.end(json);
}

/** @param {import('node:http').ServerResponse} res @param {number} status @param {string} error @param {string[]} message */
function sendError(res, status, error, message) {
  sendJson(res, status, { trace_id: newUuid(), status, error, message, timestamp: Date.now() });
}

function newUuid() {
  const b = randomBytes(16);
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x40;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

const esc = (/** @type {string} */ s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Creem's redirect signature (docs): sha256 hex of `k=v|...|salt=<apiKey>`, params in URL order, empty/null skipped.
 * @param {[string, string][]} pairs
 * @param {string} apiKey
 */
export function redirectSignature(pairs, apiKey) {
  const parts = pairs.filter(([, v]) => v !== '' && v !== 'null').map(([k, v]) => `${k}=${v}`);
  parts.push(`salt=${apiKey}`);
  return createHash('sha256').update(parts.join('|')).digest('hex');
}

/**
 * @param {{ port?: number, host?: string, apiKey?: string, webhookSecret?: string, webhookUrl?: string | null }} [options]
 * @returns {Promise<{ url: string, close: () => Promise<void> }>}
 */
export async function startFakeCreem(options = {}) {
  const apiKey = options.apiKey ?? FAKE_API_KEY;
  const webhookSecret = options.webhookSecret ?? FAKE_WEBHOOK_SECRET;
  const host = options.host ?? '127.0.0.1';
  let knobs = defaultKnobs();
  if (options.webhookUrl) knobs.webhookUrl = options.webhookUrl;
  /** @type {any[]} */
  let ring = [];
  /** @type {Map<string, any>} */ let products;
  /** @type {Map<string, any>} */ let checkouts;
  /** @type {Map<string, any>} */ let orders;
  /** @type {Map<string, any>} */ let customers;
  /** @type {Map<string, any>} */ let transactions;
  /** @type {Map<string, any>} */ let refunds;
  /** @type {Map<string, any>} */ let events;
  /** @type {any[]} */ let held;
  /** @type {Set<NodeJS.Timeout>} */
  const timers = new Set();
  let baseUrl = '';
  let closed = false;

  function seed() {
    products = new Map([
      [FAKE_PRODUCT_ID, { id: FAKE_PRODUCT_ID, name: 'New Year Pass', description: 'New Year Pass 2027', price: 700, currency: 'USD', status: 'active', created: Date.now() }],
      [FAKE_STREAMER_PRODUCT_ID, { id: FAKE_STREAMER_PRODUCT_ID, name: 'Streamer Pass', description: 'Streamer Pass 2027', price: 1900, currency: 'USD', status: 'active', created: Date.now() }],
    ]);
    checkouts = new Map();
    orders = new Map();
    customers = new Map();
    transactions = new Map();
    refunds = new Map();
    events = new Map();
    held = [];
  }
  seed();

  function resetAll() {
    for (const t of timers) clearTimeout(t);
    timers.clear();
    knobs = defaultKnobs();
    if (options.webhookUrl) knobs.webhookUrl = options.webhookUrl;
    ring = [];
    seed();
  }

  /** @param {any} entry */
  function note(entry) {
    ring.push({ at: new Date().toISOString(), ...entry });
    if (ring.length > RING) ring.shift();
  }

  // ---------- entities ----------
  const productEntity = (/** @type {any} */ p) => ({
    id: p.id, object: 'product', name: p.name, description: p.description, price: p.price, currency: p.currency,
    billing_type: 'onetime', billing_period: 'once', recurring_interval: null, recurring_interval_count: null,
    trial_period_days: null, trial_price: null, status: p.status, tax_mode: 'inclusive', business_net_pricing: false,
    tax_category: 'digital-goods-service', default_success_url: '', created_at: iso(p.created), updated_at: iso(p.created), mode: 'test',
  });
  const customerEntity = (/** @type {any} */ c) => ({
    id: c.id, object: 'customer', email: c.email, name: c.name ?? null, metadata: null, country: 'NL', external_id: null,
    created_at: iso(c.created), updated_at: iso(c.created), mode: 'test',
  });
  const orderEntity = (/** @type {any} */ o) => ({
    object: 'order', id: o.id, customer: o.customerId, product: o.productId, amount: o.amount, currency: o.currency, sub_total: o.amount,
    tax_amount: 0, amount_due: o.amount, amount_paid: o.amount, status: 'paid', type: 'onetime', transaction: o.transactionId,
    created_at: iso(o.created), updated_at: iso(o.created), mode: 'test',
  });
  const transactionEntity = (/** @type {any} */ t) => ({
    id: t.id, object: 'transaction', mode: 'test', amount: t.amount, amount_paid: t.amount, currency: t.currency, type: 'payment',
    tax_country: 'NL', tax_amount: 0, status: t.status, refunded_amount: t.refunded ?? 0, order: t.orderId, customer: t.customerId,
    description: 'One-time payment', created_at: t.created,
  });
  /** The checkout object as GET shows it (and as the webhook carries it once completed). */
  function checkoutEntity(/** @type {any} */ c, forWebhook = false) {
    const done = c.status === 'completed';
    const o = c.orderId ? orders.get(c.orderId) : undefined;
    /** @type {Record<string, any>} */
    const e = {
      id: c.id, object: 'checkout', request_id: c.requestId ?? null,
      ...(done && o ? { order: orderEntity(o) } : {}),
      product: done ? productEntity(products.get(c.productId)) : c.productId,
      units: c.units,
      ...(done && c.customerId ? { customer: customerEntity(customers.get(c.customerId)) } : {}),
      custom_fields: [], status: c.status, metadata: c.metadata ?? null, mode: 'test',
    };
    if (!forWebhook) {
      e.checkout_url = `${baseUrl}/pay/${c.id}`;
      e.success_url = c.successUrl ?? null;
    }
    return e;
  }

  // ---------- webhooks ----------
  function sign(/** @type {string} */ raw) {
    return createHmac('sha256', webhookSecret).update(raw).digest('hex');
  }

  /** One HTTP send of a delivery; records it in the ring. @returns {Promise<boolean>} */
  async function send(/** @type {any} */ d, /** @type {string} */ kind) {
    const url = knobs.webhookUrl;
    if (!url) return false;
    let status = 0;
    try {
      const ctl = AbortSignal.timeout(Math.max(200, DELIVERY_TIMEOUT_MS / Math.max(1, knobs.timeScale)));
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'creem-signature': sign(d.raw) },
        body: d.raw,
        signal: ctl,
      });
      status = res.status;
      await res.arrayBuffer();
    } catch {
      status = 0;
    }
    note({ direction: 'webhook', kind, eventId: d.id, eventType: d.eventType, attempt: d.attempts, status, signature: sign(d.raw) });
    return status >= 200 && status < 300;
  }

  async function attempt(/** @type {any} */ d) {
    if (closed) return;
    d.attempts += 1;
    const ok = await send(d, 'delivery');
    if (knobs.duplicate && d.attempts === 1) await send(d, 'duplicate');
    d.state = ok ? 'delivered' : 'failed';
    if (!ok && knobs.webhookUrl && d.attempts < MAX_ATTEMPTS && !closed) {
      const t = setTimeout(() => {
        timers.delete(t);
        void attempt(d);
      }, (RETRY_MS[d.attempts - 1] ?? 1000) / Math.max(1, knobs.timeScale));
      t.unref();
      timers.add(t);
    }
  }

  /** @param {string} eventType @param {any} object */
  function makeEvent(eventType, object) {
    const id = newId('evt').replace(/^evt_/, 'evt_');
    const created_at = Date.now();
    const raw = JSON.stringify({ id, eventType, created_at, object });
    const d = { id, eventType, created_at, object, raw, attempts: 0, state: 'new' };
    events.set(id, d);
    return d;
  }

  function emit(/** @type {string} */ eventType, /** @type {any} */ object) {
    const d = makeEvent(eventType, object);
    if (knobs.reorder) held.push(d);
    else void attempt(d);
    return d;
  }

  function flushHeld() {
    const batch = held.splice(0).reverse();
    for (const d of batch) void attempt(d);
  }

  const refundObject = (/** @type {any} */ r, /** @type {any} */ t) => {
    const o = orders.get(t.orderId);
    const c = [...checkouts.values()].find((x) => x.orderId === t.orderId);
    return {
      id: r.id, object: 'refund', status: r.status, refund_amount: r.amount, refund_currency: t.currency, reason: r.reason,
      transaction: transactionEntity(t),
      checkout: c ? { id: c.id, object: 'checkout', request_id: c.requestId ?? null, product: c.productId, units: c.units, custom_fields: [], status: 'completed', metadata: c.metadata ?? null, mode: 'test' } : null,
      order: o ? orderEntity(o) : null,
      customer: customerEntity(customers.get(t.customerId)),
      created_at: Date.now(), mode: 'test',
    };
  };

  function doRefund(/** @type {any} */ t, /** @type {string} */ status, /** @type {string} */ reason) {
    const r = { id: newId('ref'), status, amount: t.amount, reason, transactionId: t.id };
    refunds.set(r.id, r);
    if (status === 'succeeded') {
      t.status = 'refunded';
      t.refunded = t.amount;
      emit('refund.created', refundObject(r, t));
    }
    return r;
  }

  // ---------- payment ----------
  /** @param {any} c @param {string} card @param {string | undefined} email */
  function completePayment(c, card, email) {
    if (c.status === 'expired') return { ok: false, code: 410, message: 'This checkout has expired.' };
    if (c.status === 'completed') return { ok: false, code: 409, message: 'This checkout is already paid.' };
    const verdict = /** @type {Record<string, { ok: boolean, message?: string }>} */ (CARDS)[card.replace(/\s+/g, '')];
    if (!verdict) return { ok: false, code: 402, message: 'Your card number is invalid.' };
    if (!verdict.ok) return { ok: false, code: 402, message: verdict.message ?? 'declined' };
    const p = products.get(c.productId);
    const now = Date.now();
    const buyer = email || c.email || 'buyer@example.test';
    const cust = { id: newId('cust'), email: buyer, name: 'Tester Test', created: now };
    customers.set(cust.id, cust);
    const amount = p.price * c.units;
    const order = { id: newId('ord'), customerId: cust.id, productId: p.id, amount, currency: p.currency, transactionId: newId('tran'), created: now };
    orders.set(order.id, order);
    const tx = { id: order.transactionId, amount, currency: p.currency, status: 'paid', orderId: order.id, customerId: cust.id, created: now, refunded: 0 };
    transactions.set(tx.id, tx);
    c.status = 'completed';
    c.orderId = order.id;
    c.customerId = cust.id;
    emit('checkout.completed', checkoutEntity(c, true));

    /** @type {[string, string][]} */
    const pairs = [['checkout_id', c.id], ['order_id', order.id], ['customer_id', cust.id], ['product_id', p.id]];
    if (c.requestId) pairs.splice(knobs.requestIdFirst ? 0 : pairs.length, 0, ['request_id', c.requestId]);
    const target = new URL(c.successUrl ?? `${baseUrl}/pay/${c.id}/done`);
    for (const [k, v] of pairs) if (v !== '') target.searchParams.append(k, v);
    target.searchParams.append('signature', redirectSignature(pairs, apiKey));
    return { ok: true, redirect: target.toString(), orderId: order.id, customerId: cust.id, transactionId: tx.id };
  }

  const payPage = (/** @type {any} */ c, /** @type {string} */ message) => {
    const p = products.get(c.productId);
    return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Fake Creem checkout</title><body>
<h1>Fake Creem checkout</h1><p>${esc(p.name)}: ${(p.price / 100).toFixed(2)} ${esc(p.currency)} (${esc(c.status)})</p>
${message ? `<p role="alert">${esc(message)}</p>` : ''}
<form method="post" action="/pay/${esc(c.id)}">
<label>Email <input name="email" type="email" value="${esc(c.email ?? '')}"></label>
<label>Card <input name="card" value="4111 1111 1111 1111"></label>
<button type="submit">Pay</button></form>
<p>Test cards: 4111 1111 1111 1111 pays; 4507 9900 0000 0028 declined; 0010 insufficient funds; 0044 incorrect CVC.</p></body></html>`;
  };

  // ---------- http ----------
  function authError(/** @type {import('node:http').IncomingMessage} */ req, /** @type {import('node:http').ServerResponse} */ res) {
    const k = req.headers['x-api-key'];
    if (typeof k !== 'string' || k === '') {
      sendError(res, 401, 'Unauthorized', ['Invalid or missing API key']);
      return true;
    }
    if (k !== apiKey) {
      sendError(res, 403, 'Forbidden', ['Invalid API key']);
      return true;
    }
    return false;
  }

  /** @param {URL} url @param {import('node:http').ServerResponse} res */
  function search(url, res) {
    const q = url.searchParams;
    const parse = (/** @type {string} */ s) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(`${s}T00:00:00Z`) : Date.parse(s));
    const after = q.get('created_after');
    const before = q.get('created_before');
    const a = after ? parse(after) : null;
    const b = before ? parse(before) : null;
    if ((after && Number.isNaN(a)) || (before && Number.isNaN(b))) return sendError(res, 400, 'Bad Request', ['created_after and created_before must be dates or UTC-offset date-times']);
    const status = q.get('status');
    const want = status === 'chargeback' ? 'chargedBack' : status;
    let items = [...transactions.values()].filter((t) => {
      if (q.get('order_id') && t.orderId !== q.get('order_id')) return false;
      if (q.get('customer_id') && t.customerId !== q.get('customer_id')) return false;
      if (q.get('product_id') && orders.get(t.orderId)?.productId !== q.get('product_id')) return false;
      if (want && t.status !== want) return false;
      if (a !== null && t.created < a) return false;
      if (b !== null && t.created >= b) return false;
      return true;
    });
    items.sort((x, y) => y.created - x.created);
    const size = Math.min(100, Math.max(1, Number(q.get('page_size') ?? 10) || 10));
    const page = Math.max(1, Number(q.get('page_number') ?? 1) || 1);
    const totalPages = Math.max(1, Math.ceil(items.length / size));
    sendJson(res, 200, {
      items: items.slice((page - 1) * size, page * size).map(transactionEntity),
      pagination: { total_records: items.length, total_pages: totalPages, current_page: page, next_page: page < totalPages ? page + 1 : null, prev_page: page > 1 ? page - 1 : null },
    });
  }

  /** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res */
  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://fake');
    const path = url.pathname;
    const method = req.method ?? 'GET';
    const raw = method === 'GET' || method === 'HEAD' ? '' : await readRaw(req);
    const isForm = /x-www-form-urlencoded/.test(String(req.headers['content-type'] ?? ''));
    const body = isForm ? Object.fromEntries(new URLSearchParams(raw)) : tryJson(raw);

    if (!path.startsWith('/_control/')) {
      note({ direction: 'in', method, path: path + url.search, headers: { 'x-api-key': req.headers['x-api-key'] ? '[present]' : undefined }, body: raw === '' ? undefined : redact(isForm ? raw : body) });
    }

    // Control API (fake only).
    if (path === '/_control/requests' && method === 'GET') return sendJson(res, 200, ring);
    if (path === '/_control/reset' && method === 'POST') {
      resetAll();
      return sendJson(res, 200, { ok: true });
    }
    if (path.startsWith('/_control/creem')) {
      if (method !== 'POST' || body === null) return sendJson(res, 400, { error: 'bad control request' });
      const b = /** @type {Record<string, any>} */ (body);
      const sub = path.slice('/_control/creem'.length);
      if (sub === '' || sub === '/') {
        const wasReordering = knobs.reorder;
        for (const k of Object.keys(defaultKnobs())) if (k in b) knobs[k] = b[k];
        if (b.product && typeof b.product === 'object') Object.assign(products.get(b.product.id ?? FAKE_PRODUCT_ID) ?? {}, b.product);
        if (wasReordering && !knobs.reorder) flushHeld();
        return sendJson(res, 200, { ok: true, knobs });
      }
      if (sub === '/pay') {
        // By Creem checkout id, or by our order id (the `request_id` / `metadata.orderId` the server sent): the web
        // contract test (`tests/contract/checkout.http.test.ts`) knows only the order.
        const c = b.checkoutId !== undefined
          ? checkouts.get(b.checkoutId)
          : [...checkouts.values()].find((x) => b.orderId !== undefined && (x.requestId === b.orderId || x.metadata?.orderId === b.orderId));
        if (!c) return sendJson(res, 404, { error: 'unknown checkout' });
        const r = completePayment(c, String(b.card ?? '4111111111111111'), b.email);
        return sendJson(res, 200, r);
      }
      if (sub === '/expire') {
        const c = checkouts.get(b.checkoutId);
        if (!c) return sendJson(res, 404, { error: 'unknown checkout' });
        if (c.status === 'pending') c.status = 'expired';
        return sendJson(res, 200, { ok: true, status: c.status });
      }
      if (sub === '/dispute') {
        const t = transactions.get(b.transactionId);
        if (!t) return sendJson(res, 404, { error: 'unknown transaction' });
        t.status = 'chargedBack';
        const c = [...checkouts.values()].find((x) => x.orderId === t.orderId);
        const d = emit('dispute.created', {
          id: newId('disp'), object: 'dispute', amount: t.amount, currency: t.currency,
          transaction: { ...transactionEntity(t), status: 'chargeback' },
          checkout: c ? { id: c.id, object: 'checkout', request_id: c.requestId ?? null, product: c.productId, units: c.units, status: 'completed', metadata: c.metadata ?? null, mode: 'test' } : null,
          order: orderEntity(orders.get(t.orderId)), customer: customerEntity(customers.get(t.customerId)), created_at: Date.now(), mode: 'test',
        });
        return sendJson(res, 200, { ok: true, eventId: d.id });
      }
      if (sub === '/refund-dashboard') {
        const t = transactions.get(b.transactionId);
        if (!t) return sendJson(res, 404, { error: 'unknown transaction' });
        const r = doRefund(t, 'succeeded', 'requested_by_customer');
        return sendJson(res, 200, { ok: true, refundId: r.id });
      }
      if (sub === '/refund-settle') {
        const r = refunds.get(b.refundId) ?? [...refunds.values()].find((x) => x.status === 'pending');
        const t = r ? transactions.get(r.transactionId) : undefined;
        if (!r || !t) return sendJson(res, 404, { error: 'no pending refund' });
        r.status = 'succeeded';
        t.status = 'refunded';
        t.refunded = t.amount;
        emit('refund.created', refundObject(r, t));
        return sendJson(res, 200, { ok: true, refundId: r.id });
      }
      if (sub === '/resend' || sub === '/redeliver') {
        const e = events.get(b.eventId);
        if (!e) return sendJson(res, 404, { error: 'unknown event' });
        if (sub === '/resend') {
          // Manual resend from the dashboard: same object, new event id and created_at.
          const d = makeEvent(e.eventType, e.object);
          void attempt(d);
          return sendJson(res, 200, { ok: true, eventId: d.id });
        }
        void attempt({ ...e, attempts: e.attempts });
        return sendJson(res, 200, { ok: true, eventId: e.id });
      }
      return sendJson(res, 404, { error: 'unknown control' });
    }

    // Hosted payment page.
    const pay = /^\/pay\/([A-Za-z0-9_]+)(\/done)?$/.exec(path);
    if (pay) {
      const c = checkouts.get(/** @type {string} */ (pay[1]));
      if (!c) {
        res.writeHead(404, { 'content-type': 'text/plain' });
        return res.end('unknown checkout');
      }
      if (pay[2]) {
        res.writeHead(200, { 'content-type': 'text/plain' });
        return res.end('paid');
      }
      if (method === 'GET') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(payPage(c, ''));
      }
      if (method === 'POST') {
        const form = /** @type {Record<string, string>} */ (body ?? {});
        const r = completePayment(c, String(form.card ?? ''), form.email);
        if (r.ok) {
          res.writeHead(302, { location: /** @type {string} */ (r.redirect) });
          return res.end();
        }
        res.writeHead(r.code ?? 402, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(payPage(c, r.message ?? 'declined'));
      }
    }

    // REST.
    if (path.startsWith('/v1/')) {
      if (authError(req, res)) return;
      if (knobs.slowMs > 0) await sleep(knobs.slowMs);
      if (knobs.down) return sendError(res, 503, 'Service Unavailable', ['Creem is down (fake)']);
      if (typeof knobs.forceStatus === 'number') return sendError(res, knobs.forceStatus, 'Forced', [`forced ${knobs.forceStatus} (fake)`]);
      if (knobs.status429) return sendJson(res, 429, { trace_id: newUuid(), status: 429, error: 'Too Many Requests', message: ['Rate limit exceeded'], timestamp: Date.now() }, { 'retry-after': '1' });

      if (path === '/v1/checkouts' && method === 'POST') {
        const b = /** @type {Record<string, any> | null} */ (body);
        if (!b || typeof b !== 'object') return sendError(res, 400, 'Bad Request', ['body must be valid JSON']);
        if (typeof b.product_id !== 'string' || b.product_id === '') return sendError(res, 400, 'Bad Request', ['product_id must be a string']);
        const p = products.get(b.product_id);
        if (!p) return sendError(res, 400, 'Bad Request', ['Product not found']);
        // Assumption (not documented): an archived product cannot be bought.
        if (p.status === 'archived') return sendError(res, 400, 'Bad Request', ['Product is archived']);
        const c = {
          id: newId('ch'), status: 'pending', productId: p.id, units: typeof b.units === 'number' ? b.units : 1,
          requestId: typeof b.request_id === 'string' ? b.request_id : undefined,
          metadata: b.metadata && typeof b.metadata === 'object' ? b.metadata : undefined,
          successUrl: typeof b.success_url === 'string' ? b.success_url : undefined,
          email: typeof b.customer?.email === 'string' ? b.customer.email : undefined,
        };
        checkouts.set(c.id, c);
        return sendJson(res, 200, { ...checkoutEntity(c), mode: 'test' });
      }
      if (path === '/v1/checkouts' && method === 'GET') {
        const c = checkouts.get(url.searchParams.get('checkout_id') ?? '');
        return c ? sendJson(res, 200, checkoutEntity(c)) : sendError(res, 404, 'Bad Request', ['Checkout not found']);
      }
      const prod = /^\/v1\/products\/([^/]+)$/.exec(path);
      if (prod && method === 'GET') {
        const p = products.get(decodeURIComponent(/** @type {string} */ (prod[1])));
        return p ? sendJson(res, 200, productEntity(p)) : sendError(res, 404, 'Bad Request', ['Product not found']);
      }
      if (path === '/v1/transactions' && method === 'GET') {
        const t = transactions.get(url.searchParams.get('transaction_id') ?? '');
        return t ? sendJson(res, 200, transactionEntity(t)) : sendError(res, 404, 'Bad Request', ['Transaction not found']);
      }
      if (path === '/v1/transactions/search' && method === 'GET') return search(url, res);
      if (path === '/v1/refunds' && method === 'POST') {
        const b = /** @type {Record<string, any> | null} */ (body);
        const t = transactions.get(typeof b?.transaction_id === 'string' ? b.transaction_id : '');
        if (!t) return sendError(res, 404, 'Bad Request', ['Transaction not found']);
        if (t.status !== 'paid') return sendError(res, 400, 'Bad Request', ['Transaction is not refundable']);
        if (knobs.refundMode === 'down') return sendError(res, 503, 'Service Unavailable', ['Refunds are down (fake)']);
        const status = knobs.refundMode === 'pending' ? 'pending' : knobs.refundMode === 'failed' ? 'failed' : 'succeeded';
        if (status === 'failed') {
          refunds.set(newId('ref'), { status, transactionId: t.id });
          return sendJson(res, 200, { status });
        }
        doRefund(t, status, 'requested_by_customer');
        return sendJson(res, 200, { status });
      }
    }
    sendError(res, 404, 'Not Found', [`No route ${method} ${path}`]);
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) sendError(res, 500, 'Internal Server Error', ['fake failure']);
      else res.end();
    });
  });
  await new Promise((resolve) => server.listen(options.port ?? 0, host, () => resolve(undefined)));
  const addr = /** @type {import('node:net').AddressInfo} */ (server.address());
  baseUrl = `http://${host}:${addr.port}`;

  return {
    url: baseUrl,
    close: async () => {
      closed = true;
      for (const t of timers) clearTimeout(t);
      timers.clear();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(() => resolve(undefined)));
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const arg = (/** @type {string} */ name) => {
    const i = process.argv.indexOf(`--${name}`);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  const f = await startFakeCreem({
    port: Number(arg('port') ?? 4700),
    ...(arg('api-key') ? { apiKey: arg('api-key') } : {}),
    ...(arg('webhook-secret') ? { webhookSecret: arg('webhook-secret') } : {}),
    ...(arg('webhook-url') ? { webhookUrl: arg('webhook-url') } : {}),
  });
  console.log(`fake creem at ${f.url}`);
}

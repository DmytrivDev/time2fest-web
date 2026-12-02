import { beforeAll } from 'vitest';
import type { CheckoutService, Order } from '@/lib/api/contracts/checkout';
import { createHttpCheckout } from '@/lib/api/http/checkout';
import type { ProfileFetch } from '@/lib/api/http/profile';
import { describeDomain, type CheckoutSuiteCtx } from './checkout.suite';

const BASE = process.env.T2F_SERVER_URL ?? '';
const ORIGIN = process.env.T2F_HTTP_ORIGIN ?? 'http://localhost:3000';
/** Control URL of the Creem fake (`fakes/creem`); the server's `payments-config` door points its Creem client at it. */
const FAKE = process.env.T2F_FAKE_CREEM_URL ?? '';

/** Minimal cookie jar by name (one host): stores `set-cookie`, drops deleted cookies. */
class Jar {
  private readonly cookies = new Map<string, string>();
  store(headers: Headers): void {
    for (const line of headers.getSetCookie()) {
      const [pair = '', ...attrs] = line.split(';');
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const maxAge = attrs.map((a) => /^\s*max-age=(-?\d+)/i.exec(a)?.[1]).find((v) => v !== undefined);
      if (value === '' || (maxAge !== undefined && Number(maxAge) <= 0)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
  header(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

async function door(path: string, body: unknown): Promise<Response> {
  return fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeAll(async () => {
  if (!FAKE) throw new Error('T2F_FAKE_CREEM_URL is not set: start the Creem fake (fakes/creem) and pass its URL');
  const reset = await door('/api/_test/reset', {});
  if (!reset.ok) throw new Error(`reset door ${reset.status}`);
  const cfg = await door('/api/_test/payments-config', { fakeBase: FAKE });
  if (!cfg.ok) throw new Error(`payments-config door ${cfg.status}`);
  // The reset empties the fake product list: list the fake pass product ($7) and select it (priceVersion 1).
  const list = [{ productId: 'prod_fake_pass', key: 'pass', price: { amount: 700, currency: 'USD' } }];
  const products = await door('/api/_test/site', { action: 'products', list });
  const select = await door('/api/_test/site', { action: 'select', key: 'pass', productId: 'prod_fake_pass' });
  if (!products.ok || !select.ok) throw new Error(`site door ${products.status}/${select.status}`);
  const state = (await (await fetch(`${BASE}/api/site/state`)).json()) as { products: { key: string; priceVersion: number }[] };
  passPriceVersion = state.products.find((p) => p.key === 'pass')?.priceVersion ?? 1;
}, 60_000);

/** Cookie jar of each service made by `makeService` (the signed-in buyer's session lives in it). */
const jars = new WeakMap<CheckoutService, Jar>();
let buyerSeq = 0;

/** One buyer = one cookie jar (the server makes the guest subject on the first call). */
function makeService(): CheckoutService {
  const jar = new Jar();
  const raw = async (input: string, init: { method: string; headers?: Record<string, string>; body?: string }) => {
    const headers: Record<string, string> = { origin: ORIGIN, ...init.headers };
    const cookie = jar.header();
    if (cookie) headers.cookie = cookie;
    const res = await fetch(`${BASE}${input}`, { method: init.method, headers, body: init.body });
    jar.store(res.headers);
    return res;
  };
  const svc = createHttpCheckout({ fetch: raw as unknown as ProfileFetch, transport: null });
  jars.set(svc, jar);
  return svc;
}

/** AC-22: a purchase needs a verified account. Signs the service's jar in by an e-mail code (the `auth/last-code` door reads it). */
async function signInBuyer(svc: CheckoutService): Promise<void> {
  const jar = jars.get(svc);
  if (!jar) throw new Error('signIn: the service was not made by makeService');
  const email = `buyer-${Date.now().toString(36)}-${++buyerSeq}@example.com`;
  const post = async (path: string, body: unknown) => {
    const headers: Record<string, string> = { origin: ORIGIN, 'content-type': 'application/json' };
    const cookie = jar.header();
    if (cookie) headers.cookie = cookie;
    const res = await fetch(`${BASE}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
    jar.store(res.headers);
    return res;
  };
  const sent = await post('/api/auth/email-otp/send-verification-otp', { email, intent: 'signup' });
  if (!sent.ok) throw new Error(`send-verification-otp ${sent.status}`);
  const last = await door('/api/_test/auth/last-code', { to: email });
  if (!last.ok) throw new Error(`auth/last-code door ${last.status}`);
  const { value } = (await last.json()) as { value: { code: string } };
  const ok = await post('/api/auth/sign-in/email-otp', { email, otp: value.code });
  if (!ok.ok) throw new Error(`sign-in/email-otp ${ok.status}`);
}

let passPriceVersion = 1;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ctx: CheckoutSuiteCtx = {
  // Read from the site state after the pass product was selected in `beforeAll`.
  priceVersion: () => passPriceVersion,
  /** The fake pays the checkout of the order and sends the signed webhook; the status becomes `paid` within seconds. */
  async pay(svc: CheckoutService, order: Order) {
    const res = await fetch(`${FAKE}/_control/creem/pay`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderId: order.id }),
    });
    if (!res.ok) throw new Error(`fake pay ${res.status}`);
    for (let i = 0; i < 40; i++) {
      const s = await svc.status(order.id);
      if (s.ok && s.value.status === 'paid') return;
      await sleep(250);
    }
    throw new Error('the order did not become paid after the webhook');
  },
  signIn: signInBuyer,
  isolatesSubjects: true,
};

describeDomain('checkout (http)', makeService, ctx);

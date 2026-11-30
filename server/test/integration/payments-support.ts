/**
 * SPEC-17 integration helpers: the fake Creem started by the test (`startFakeCreem({port:0})`), an auth harness whose
 * deps use it (`CREEM_API_KEY_TEST`, `CREEM_API_BASE`), the `site` pass product selected through the test products,
 * guests (a fresh cookie jar → a guest on the first write), the order rows of a test and a start body.
 */
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { FAKE_API_KEY, FAKE_PRODUCT_ID, startFakeCreem } from '../../../fakes/creem/server.mjs';
import { TEST_DOOR_ACTOR } from '../../src/clock';
import { payloadOf } from '../../src/container';
import { siteOf } from '../../src/endpoints/deps';
import { chooseProduct, toggle } from '../../src/site/service';
import { buildAuthHarness, CookieJar, type AuthHarness } from '../support/authClient';
import { ownRedis } from './helpers';

export { FAKE_PRODUCT_ID };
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
export async function paymentsHarness(): Promise<PaymentsHarness> {
  const fake = (await startFakeCreem({ port: 0 })) as FakeCreem;
  const saved = { key: process.env.CREEM_API_KEY_TEST, base: process.env.CREEM_API_BASE };
  process.env.CREEM_API_KEY_TEST = FAKE_API_KEY;
  process.env.CREEM_API_BASE = fake.url;
  const redis = ownRedis();
  const h = await buildAuthHarness(redis);
  process.env.CREEM_API_KEY_TEST = saved.key;
  process.env.CREEM_API_BASE = saved.base;
  if (saved.key === undefined) delete process.env.CREEM_API_KEY_TEST;
  if (saved.base === undefined) delete process.env.CREEM_API_BASE;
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
  return ((await (await fetch(`${fake.url}/_control/requests`)).json()) as FakeRequest[]).filter((r) => r.path.startsWith('/v1/'));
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
    consent: { age18: true, immediateSupply: true, textVersion: '2026-11-26' },
    locale: 'uk',
    ...over,
  };
}

/** Order rows by subject or id (raw columns). */
export async function orderRows(pool: pg.Pool, where: { subject?: string; id?: string }): Promise<Record<string, unknown>[]> {
  if (where.id !== undefined) return (await pool.query('SELECT * FROM orders WHERE id = $1::uuid', [where.id])).rows;
  return (await pool.query('SELECT * FROM orders WHERE subject = $1 ORDER BY created_at', [where.subject])).rows;
}

/** The subject of a jar (`get-session`): the account id when signed in, else the guest id. */
export async function subjectOf(h: AuthHarness, jar: CookieJar): Promise<string> {
  const res = await h.call('/api/auth/get-session', { jar });
  const v = ((await res.json()) as { value: { user: { id: string } | null; guestId: string } }).value;
  return v.user?.id ?? v.guestId;
}

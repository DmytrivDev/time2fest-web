/**
 * SPEC-17 W13 — `POST /api/checkout` on the worktree stack with the fake Creem (AC-4 … AC-13, EC-8, EC-11):
 * idempotent start (one row, one `POST /v1/checkouts`) with the exact fake fields; consent faults → 400 with no call;
 * price-changed incl. the version-1 restart; pass-owned for an account; the three `payments-off` conditions; the sale
 * limit on a substituted clock; the 6th start → 429; Creem down → 503 + one failure, then the same clientId → `pending`.
 * SPEC-19 AC-22/AC-23: only a signed-in account with a verified email starts (guest, no session, unverified →
 * 401 `sign-in-required`, no order, no Creem call, no per-client rate row spent); the order email is the account's;
 * a body with `email` → 400.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LEGAL_TEXT_VERSIONS } from '@time2fest/contracts';
import { autopauseOf, cardTestingOf, paymentsDepsOf, rightsOf } from '../../src/endpoints/deps';
import { createPaymentsService } from '../../src/payments/service';
import { DEVICE_COOKIE } from '../../src/platform/device';
import { signIn } from '../support/authClient';
import { testEmail } from '../support/testEmail';
import { ORIGIN } from './helpers';
import {
  FAKE_PRODUCT_ID,
  PASS_CENTS,
  clientId,
  fakeKnobs,
  fakeRequests,
  newJar,
  orderRows,
  paymentsHarness,
  resetFake,
  selectPass,
  setSwitch,
  startBody,
  subjectOf,
  until,
  type PaymentsHarness,
  resetCardTesting,
  resetStartIpLimits,
} from './payments-support';

let p: PaymentsHarness;
let version = 0;
const grants: string[] = [];
const subjects: string[] = [];

/** A jar signed in by code as a fresh test account (the only kind of buyer since SPEC-19 AC-22). */
const account = async (tag: string): Promise<{ jar: ReturnType<typeof newJar>; id: string; email: string }> => {
  const jar = newJar();
  const email = testEmail(tag);
  expect((await signIn(p.h, p.redis, jar, email)).status).toBe(200);
  const id = await subjectOf(p.h, jar);
  subjects.push(id);
  return { jar, id, email };
};
const start = async (body: Record<string, unknown>, given?: ReturnType<typeof newJar>) => {
  const jar = given ?? (await account('cs-buyer')).jar;
  const res = await p.h.call('/api/checkout', { body, jar });
  const json = (await res.json()) as { ok: boolean; value?: { order: { id: string; status: string; price: unknown; priceVersion: number }; checkoutUrl: string }; error?: { code: string; reason?: string } };
  return { res, json, jar };
};
const posts = async () => (await fakeRequests(p.fake)).filter((r) => r.method === 'POST' && r.path === '/v1/checkouts');

beforeAll(async () => {
  p = await paymentsHarness();
  version = await selectPass(p.h);
}, 300_000);
beforeEach(async () => {
  await resetStartIpLimits(p.h);
  // The suite starts more than 20 new subjects in 10 min: keep the card-testing guard down between cases.
  await cardTestingOf(p.h.deps).reset();
  await p.h.deps.redis.deleteByPrefix('rl:checkout-start-tight:');
  await resetFake(p.fake);
});
afterAll(async () => {
  await resetCardTesting(p.h);
  await p.pool.query('DELETE FROM orders WHERE subject = ANY($1::text[])', [subjects]);
  await p.pool.query('DELETE FROM passes WHERE grant_ref = ANY($1::text[])', [grants]);
  await p.close();
});

describe('checkout start', { timeout: 120_000 }, () => {
  it('two identical starts → one order, one Creem session, exact fields, consent and locale stored (AC-4, AC-6, AC-7)', async () => {
    const buyer = await account('cs-idem');
    await p.pool.query('UPDATE users SET email = upper(email) WHERE id::text = $1', [buyer.id]);
    const email = buyer.email;
    const body = startBody(version);
    const a = await start(body, buyer.jar);
    expect(a.res.status).toBe(200);
    const b = await start(body, a.jar);
    expect(b.res.status).toBe(200);
    const order = a.json.value!.order;
    expect(b.json.value!.order.id).toBe(order.id);
    expect(b.json.value!.checkoutUrl).toBe(a.json.value!.checkoutUrl);
    expect(order.status).toBe('pending');
    expect(order.price).toEqual({ amount: PASS_CENTS, currency: 'USD' });
    expect(a.json.value!.checkoutUrl).toMatch(new RegExp(`^${p.fake.url}/pay/ch_`));

    const subject = await subjectOf(p.h, a.jar);
    subjects.push(subject);
    const rows = await orderRows(p.pool, { subject });
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.status).toBe('pending');
    expect(row.email).toBe(email.toLowerCase());
    expect(row.locale).toBe('uk');
    expect(row.consent_text_version).toBe(LEGAL_TEXT_VERSIONS.at(-1));
    expect(Number(row.consent_age18_at)).toBeGreaterThan(0);
    expect(Number(row.consent_supply_at)).toBe(Number(row.consent_age18_at));
    expect(row.device_id).toBe(a.jar.get(DEVICE_COOKIE));
    expect(row.account_id).toBe(buyer.id);

    const sent = await posts();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toEqual({
      product_id: FAKE_PRODUCT_ID,
      request_id: order.id,
      success_url: `${ORIGIN}/uk/pass?order=${order.id}`,
      metadata: { orderId: order.id },
      customer: { email: '[redacted]' },
    });
  });

  it('a hostile returnPath becomes / in success_url (AC-8)', async () => {
    const a = await start(startBody(version, { returnPath: '//evil.example/x' }));
    expect(a.res.status).toBe(200);
    subjects.push(await subjectOf(p.h, a.jar));
    expect((await posts())[0]!.body!.success_url).toBe(`${ORIGIN}/?order=${a.json.value!.order.id}`);
  });

  it('each consent fault → 400 without an order or a Creem call (AC-6)', async () => {
    const ok = { age18: true, immediateSupply: true, textVersion: LEGAL_TEXT_VERSIONS.at(-1)! };
    const faults = [
      { consent: { ...ok, age18: false } },
      { consent: { age18: true, textVersion: LEGAL_TEXT_VERSIONS.at(-1)! } },
      { consent: { ...ok, immediateSupply: 'true' } },
      { consent: { ...ok, textVersion: '2020-01-01' } },
      { consent: undefined },
      { price: { amount: 1, currency: 'USD' } },
    ];
    for (const f of faults) {
      const r = await start(startBody(version, { ...f }));
      expect(r.res.status).toBe(400);
      expect(r.json.error?.code).toBe('validation');
      const s = await subjectOf(p.h, r.jar);
      subjects.push(s);
      expect(await orderRows(p.pool, { subject: s })).toEqual([]);
    }
    expect(await fakeRequests(p.fake)).toEqual([]);
  });

  it('price-changed → 409 without an order; after a reset the version-1 restart works (AC-5)', async () => {
    const stale = await start(startBody(version + 1));
    expect(stale.res.status).toBe(409);
    expect(stale.json.error).toMatchObject({ code: 'conflict', reason: 'price-changed' });
    const s = await subjectOf(p.h, stale.jar);
    subjects.push(s);
    expect(await orderRows(p.pool, { subject: s })).toEqual([]);

    version = await selectPass(p.h); // reset → 1
    expect(version).toBe(1);
    const again = await start(startBody(1));
    expect(again.res.status).toBe(200);
    subjects.push(await subjectOf(p.h, again.jar));
    version = await selectPass(p.h, { reset: false }); // 2
    const old = await start(startBody(1));
    expect(old.json.error).toMatchObject({ code: 'conflict', reason: 'price-changed' });
    subjects.push(await subjectOf(p.h, old.jar));
  });

  it('guest, no session, unverified account → 401 sign-in-required; no order, no Creem call, no client row spent (SPEC-19 AC-22)', async () => {
    const ip = `203.0.113.${Math.floor(Math.random() * 250) + 1}`;
    // 11 guests from one client: all refused before the per-client rows (`checkout-start-ip` allows 10 a minute).
    for (let i = 0; i < 11; i += 1) {
      const jar = newJar();
      const res = await p.h.call('/api/checkout', { body: startBody(version), jar, ip });
      expect(res.status).toBe(401);
      expect(((await res.json()) as { error: unknown }).error).toEqual({ code: 'unauthorized', reason: 'sign-in-required' });
      const guest = await subjectOf(p.h, jar);
      subjects.push(guest);
      expect(await orderRows(p.pool, { subject: guest })).toEqual([]);
    }
    const buyer = await account('cs-after-guests');
    expect((await p.h.call('/api/checkout', { body: startBody(version), jar: buyer.jar, ip })).status).toBe(200);
    await resetFake(p.fake);

    const unverified = await account('cs-unverified');
    await p.pool.query('UPDATE users SET email_verified = false WHERE id::text = $1', [unverified.id]);
    const u = await start(startBody(version), unverified.jar);
    expect(u.res.status).toBe(401);
    expect(u.json.error).toEqual({ code: 'unauthorized', reason: 'sign-in-required' });
    expect(await orderRows(p.pool, { subject: unverified.id })).toEqual([]);

    // The service refuses a guest subject too (no route in front).
    const svc = createPaymentsService(paymentsDepsOf(p.h.deps));
    const guest = { subject: `cs-g-${randomUUID()}`, subjectKind: 'guest' as const, device: `dev-${randomUUID()}`, origin: ORIGIN, body: startBody(version) as never };
    expect(await svc.start(guest)).toEqual({ ok: false, error: { code: 'unauthorized', reason: 'sign-in-required' } });
    expect(await fakeRequests(p.fake)).toEqual([]);
  });

  it('a body with email → 400 validation, no order (SPEC-19 AC-23)', async () => {
    const buyer = await account('cs-body-email');
    const r = await start(startBody(version, { email: testEmail('cs-other') }), buyer.jar);
    expect(r.res.status).toBe(400);
    expect(r.json.error?.code).toBe('validation');
    expect(await orderRows(p.pool, { subject: buyer.id })).toEqual([]);
    expect(await fakeRequests(p.fake)).toEqual([]);
  });

  it('pass-owned for own holdings: an account pass, a pass on the account email → 409, no Creem call (AC-9, EC-8)', async () => {
    const own = testEmail('cs-own-acc');
    const ojar = newJar();
    expect((await signIn(p.h, p.redis, ojar, own)).status).toBe(200);
    subjects.push(await subjectOf(p.h, ojar));
    const oref = `cs-${randomUUID()}`;
    grants.push(oref);
    await rightsOf(p.h.deps).passes.grantPass({ holder: { device: `dev-${randomUUID()}`, paymentEmail: own }, source: 'purchase', grantRef: oref });
    await resetFake(p.fake);
    const o = await start(startBody(version), ojar);
    expect(o.json.error).toMatchObject({ code: 'conflict', reason: 'pass-owned' });

    const jar = newJar();
    expect((await signIn(p.h, p.redis, jar, testEmail('cs-acc'))).status).toBe(200);
    const account = await subjectOf(p.h, jar);
    subjects.push(account);
    const aref = `cs-${randomUUID()}`;
    grants.push(aref);
    await rightsOf(p.h.deps).passes.grantPass({ holder: { account }, source: 'admin', grantRef: aref });
    const a = await start(startBody(version), jar);
    expect(a.json.error).toMatchObject({ code: 'conflict', reason: 'pass-owned' });
    expect(await posts()).toEqual([]);
  });

  it('a signed-in buyer without a pass gets an account order (account_id set)', async () => {
    const jar = newJar();
    const email = testEmail('cs-acc3');
    expect((await signIn(p.h, p.redis, jar, email)).status).toBe(200);
    const account = await subjectOf(p.h, jar);
    subjects.push(account);
    const r = await start(startBody(version), jar);
    expect(r.res.status).toBe(200);
    const row = (await orderRows(p.pool, { id: r.json.value!.order.id }))[0]!;
    expect(row.account_id).toBe(account);
    expect(row.email).toBe(email.toLowerCase());
  });

  it('payments off, pass off, no selected product → 503 payments-off (AC-10)', async () => {
    const expectOff = async () => {
      const r = await start(startBody(version));
      expect(r.res.status).toBe(503);
      expect(r.json.error).toMatchObject({ code: 'unavailable', reason: 'payments-off' });
      subjects.push(await subjectOf(p.h, r.jar));
    };
    await setSwitch(p.h, 'payments', false);
    await expectOff();
    await setSwitch(p.h, 'payments', true);
    await setSwitch(p.h, 'pass', false);
    await expectOff();
    await setSwitch(p.h, 'pass', true);
    const { siteOf } = await import('../../src/endpoints/deps');
    await siteOf(p.h.deps).resetForTests?.();
    await expectOff();
    expect(await posts()).toEqual([]);
    version = await selectPass(p.h);
  });

  it('a repeat of a pending clientId while payments are off → payments-off, no URL, no Creem call (S17-09)', async () => {
    const jar = (await account('cs-rep-off')).jar;
    const body = startBody(version, { clientId: clientId() });
    const first = await start(body, jar);
    expect(first.json.value?.order.status).toBe('pending');
    subjects.push(await subjectOf(p.h, jar));
    await resetFake(p.fake);
    await setSwitch(p.h, 'payments', false);
    try {
      const again = await start(body, jar);
      expect(again.res.status).toBe(503);
      expect(again.json.error).toMatchObject({ code: 'unavailable', reason: 'payments-off' });
      expect((await fakeRequests(p.fake)).filter((r) => r.path.startsWith('/v1/'))).toEqual([]);
    } finally {
      await setSwitch(p.h, 'payments', true);
    }
  });

  it('the sale limit on the server clock: −1 s starts, at the limit → payments-off (AC-11)', async () => {
    const base = paymentsDepsOf(p.h.deps);
    const end = base.saleEnd();
    const at = (now: number) => createPaymentsService({ ...base, now: () => now });
    const subject = (await account('cs-sale')).id;
    const input = (b: Record<string, unknown>) => ({ subject, subjectKind: 'account' as const, device: `dev-${randomUUID()}`, origin: ORIGIN, body: b as never });
    const before = await at(end - 1_000).start(input(startBody(version)));
    expect(before.ok).toBe(true);
    const after = await at(end).start(input(startBody(version)));
    expect(after).toEqual({ ok: false, error: { code: 'unavailable', reason: 'payments-off' } });
  });

  /** The per-client limit counts by clock minute (`checkKeyedLimit`): start a burst only when at least 15 s of the minute are left. */
  const freshMinute = async () => {
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 15_000) await new Promise((r) => setTimeout(r, left + 50));
  };

  it('the 6th start of a subject in a minute → 429 with retryAfterMs (AC-12)', async () => {
    const jar = (await account('cs-rl')).jar;
    for (let i = 0; i < 5; i += 1) {
      const r = await start(startBody(version), jar);
      expect(r.res.status).toBe(200);
    }
    subjects.push(await subjectOf(p.h, jar));
    const sixth = await start(startBody(version), jar);
    expect(sixth.res.status).toBe(429);
    expect(sixth.json.error?.code).toBe('rate_limited');
    expect((sixth.json.error as { retryAfterMs?: number }).retryAfterMs).toBeGreaterThan(0);
  });

  it('the 11th start of one client in a minute → 429, whatever the account (S17-01, checkout-start-ip)', async () => {
    await freshMinute();
    const ip = `203.0.113.${Math.floor(Math.random() * 250) + 1}`;
    const call = (jar: ReturnType<typeof newJar>) => p.h.call('/api/checkout', { body: startBody(version), jar, ip });
    for (let i = 0; i < 10; i += 1) expect((await call((await account('cs-ip')).jar)).status).toBe(200);
    const eleventh = await call((await account('cs-ip')).jar);
    expect(eleventh.status).toBe(429);
    expect(((await eleventh.json()) as { error: { code: string } }).error.code).toBe('rate_limited');
  }, 30_000);

  it('Creem down → 503, order stays open, one failure recorded; up → same clientId → pending (AC-13, EC-11)', async () => {
    // The failure window of the autopause (W25) is fed by the Creem client's `onOutcome`, after the call.
    const autopause = autopauseOf(p.h.deps);
    await autopause.reset();
    const failures = () => autopause.failureCount(Date.now());
    const svc = createPaymentsService(paymentsDepsOf(p.h.deps));
    const subject = (await account('cs-down')).id;
    const body = startBody(version, { clientId: clientId() });
    const input = { subject, subjectKind: 'account' as const, device: `dev-${randomUUID()}`, origin: ORIGIN, body: body as never };
    await fakeKnobs(p.fake, { down: true });
    expect(await svc.start(input)).toEqual({ ok: false, error: { code: 'unavailable' } });
    expect(await until(async () => ((await failures()) === 1 ? true : undefined), 2_000)).toBe(true);
    const rows = await orderRows(p.pool, { subject });
    expect(rows.map((r) => [r.status, r.creem_checkout_id])).toEqual([['open', null]]);
    await fakeKnobs(p.fake, { down: false });
    const again = await svc.start(input);
    expect(again.ok && again.value.order.status).toBe('pending');
    expect(await failures()).toBe(1);
    expect(await orderRows(p.pool, { subject })).toHaveLength(1);

    // Through the route: down → 503 `unavailable`.
    await fakeKnobs(p.fake, { down: true });
    const r = await start(startBody(version));
    expect(r.res.status).toBe(503);
    subjects.push(await subjectOf(p.h, r.jar));
    await fakeKnobs(p.fake, { down: false });
    await autopause.reset();
  });
});

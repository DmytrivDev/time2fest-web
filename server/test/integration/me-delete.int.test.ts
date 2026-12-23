/**
 * Account self-deletion and the data export file (SPEC-20 part, pulled forward 2026-12-04) over the real pipeline, the
 * fake Creem and the fake OIDC:
 * - delete with a paid pass: 200 `{deleted:true}`, the sign-in cookies cleared, the user, sessions and profile gone, the
 *   paid order kept anonymised and NOT refunded (owner 2026-12-03), the pass stripped; the same email signs up again as
 *   a new account without the pass and buys again;
 * - delete with Google linked: the Google row goes with the user; that Google signs in to a NEW account;
 * - delete twice / on two devices: every session ends; a second call → `unauthorized`;
 * - a failing handler: the user is kept (`unavailable/erase-failed`), a retry finishes;
 * - export: attachment, the export file shape, the account's own data, no tokens;
 * - no session / a guest → 401; a foreign or missing `Origin` → 403, nothing erased; rate limits.
 */
import { parseAccountExport } from '@time2fest/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { subjectDataRegistry } from '../../src/registries/subjectData';
import type { SubjectDataRow } from '../../src/platform/subjectData';
import { CookieJar, freshIp, sessionOf, signIn, writeProbe } from '../support/authClient';
import { FAKE_OIDC_ISSUER, fakeGoogleLogin } from '../support/fakeOidc';
import { testEmail } from '../support/testEmail';
import {
  fakeKnobs,
  fakeRequests,
  legacyGuestOrder,
  orderRows,
  payCheckout,
  postWebhook,
  refundEvent,
  paymentsHarness,
  resetCardTesting,
  resetFake,
  selectPass,
  startOrder,
  subjectOf,
  until,
  webhookForwarder,
  type PaymentsHarness,
} from './payments-support';

let p: PaymentsHarness;
let forwarder: { url: string; close(): Promise<void> };
let version = 0;
const orderIds: string[] = [];
const RUN = Math.random().toString(36).slice(2, 8);

type Body = { ok: boolean; value?: Record<string, unknown>; error?: { code: string; reason?: string } };

async function call(jar: CookieJar | undefined, path: string, method: string, body?: unknown, headers?: Record<string, string>) {
  const res = await p.h.call(path, { method, ...(body !== undefined ? { body } : {}), ...(jar ? { jar } : {}), ip: freshIp(), ...(headers ? { headers } : {}) });
  return { status: res.status, headers: res.headers, text: await res.text() };
}
const json = (r: { text: string }) => JSON.parse(r.text) as Body;
const del = (jar: CookieJar | undefined, headers?: Record<string, string>) => call(jar, '/api/me/delete', 'POST', {}, headers);
const userExists = async (id: string) => ((await p.pool.query('SELECT 1 FROM users WHERE id::text = $1', [id])).rowCount ?? 0) > 0;

async function account(label: string, email = testEmail(`md-${label}`)): Promise<{ jar: CookieJar; email: string; id: string }> {
  const jar = new CookieJar();
  expect((await signIn(p.h, p.redis, jar, email)).status).toBe(200);
  const id = (await sessionOf(p.h, jar)).user?.id ?? '';
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  return { jar, email, id };
}

async function buyPass(email: string, jar: CookieJar): Promise<{ orderId: string; transactionId?: string }> {
  const o = await startOrder(p, version, email, jar);
  orderIds.push(o.orderId);
  const paid = await payCheckout(p.fake, o.checkoutId);
  expect(paid.ok).toBe(true);
  const row = await until(async () => {
    const r = (await orderRows(p.pool, { id: o.orderId }))[0];
    return r?.status === 'paid' ? r : undefined;
  }, 15_000);
  expect(row, 'order not paid').toBeDefined();
  const hasPass = await until(async () => {
    const s = (await (await p.h.call('/api/auth/get-session', { jar })).json()) as { value: { hasPass: boolean } };
    return s.value.hasPass ? true : undefined;
  }, 15_000);
  expect(hasPass, 'pass not granted').toBe(true);
  return { orderId: o.orderId, ...(paid.transactionId ? { transactionId: paid.transactionId } : {}) };
}

beforeAll(async () => {
  p = await paymentsHarness();
  version = await selectPass(p.h);
  await resetCardTesting(p.h);
  forwarder = await webhookForwarder(p.h);
  await resetFake(p.fake);
  await fakeKnobs(p.fake, { webhookUrl: forwarder.url });
}, 300_000);

afterAll(async () => {
  await forwarder.close();
  await p.pool.query('DELETE FROM payment_events WHERE order_id = ANY($1::uuid[])', [orderIds]);
  await p.pool.query('DELETE FROM passes WHERE grant_ref = ANY($1::text[])', [orderIds.map((id) => `creem:${id}`)]);
  await p.pool.query('DELETE FROM orders WHERE id = ANY($1::uuid[])', [orderIds]);
  await p.h.deps.redis.deleteByPrefix('rl:me-');
  await p.close();
});

describe('POST /api/me/delete', { timeout: 120_000 }, () => {
  it('with a paid pass: deleted, cookies cleared, order kept anonymised and not refunded; the same email signs up and buys again', async () => {
    const a = await account('pass');
    expect((await call(a.jar, '/api/me/profile', 'PATCH', { nick: `Del${RUN}` })).status).toBe(200);
    const bought = await buyPass(a.email, a.jar);
    expect(a.jar.get('__Secure-t2f.session_token')).toBeDefined();

    const r = await del(a.jar);
    expect(r.status).toBe(200);
    expect(json(r)).toEqual({ ok: true, value: { deleted: true } });
    const cleared = r.headers.getSetCookie().filter((l) => /max-age=0/i.test(l)).map((l) => l.split('=')[0]);
    expect(cleared).toContain('__Secure-t2f.session_token');
    expect(r.headers.get('cache-control')).toContain('no-store');

    expect(await userExists(a.id)).toBe(false);
    expect((await p.pool.query('SELECT 1 FROM user_sessions WHERE user_id::text = $1', [a.id])).rowCount).toBe(0);
    expect((await p.pool.query('SELECT 1 FROM profiles WHERE subject_id = $1', [a.id])).rowCount).toBe(0);
    const order = (await orderRows(p.pool, { id: bought.orderId }))[0]!;
    expect(order).toMatchObject({ status: 'paid', email: null, provider_email: null, account_id: null });
    expect(String(order.subject)).toMatch(/^erased:/);
    const pass = (await p.pool.query('SELECT attached_user_id, payment_email, erased_at, revoked_at FROM passes WHERE grant_ref = $1', [`creem:${bought.orderId}`])).rows[0];
    expect(pass).toMatchObject({ attached_user_id: null, payment_email: null, revoked_at: null });
    expect(pass?.erased_at).not.toBeNull();
    // No refund: deletion is not a refund (owner 2026-12-03).
    const refunds = (await fakeRequests(p.fake)).filter((x) => x.path === '/v1/refunds' && x.body?.transaction_id === bought.transactionId);
    expect(refunds).toHaveLength(0);
    expect((await sessionOf(p.h, a.jar)).user).toBeNull();

    // The same email signs up again: a new account, no pass, and it can buy again.
    const again = await account('pass-again', a.email);
    expect(again.id).not.toBe(a.id);
    const s = (await (await p.h.call('/api/auth/get-session', { jar: again.jar })).json()) as { value: { hasPass: boolean } };
    expect(s.value.hasPass).toBe(false);
    await buyPass(again.email, again.jar);
    // The nick of the deleted account is free.
    expect((await call(again.jar, '/api/me/profile', 'PATCH', { nick: `Del${RUN}` })).status).toBe(200);
  });

  it('an old refund never reaches the new account of the same email and browser (owner 2026-12-23)', async () => {
    type View = { hasPass: boolean; passRefund?: unknown };
    const view = async (jar: CookieJar) => ((await (await p.h.call('/api/auth/get-session', { jar })).json()) as { value: View }).value;
    const refund = async (orderId: string) => {
      const row = (await orderRows(p.pool, { id: orderId }))[0]!;
      await postWebhook(p.h, refundEvent({ transactionId: String(row.creem_transaction_id), orderId, checkoutId: String(row.creem_checkout_id) }));
      const done = await until(async () => {
        const pass = (await p.pool.query('SELECT revoked_at FROM passes WHERE grant_ref = $1', [`creem:${orderId}`])).rows[0] as { revoked_at: unknown } | undefined;
        return pass?.revoked_at != null ? true : undefined;
      }, 10_000);
      expect(done, 'pass not revoked').toBe(true);
    };
    // A pass once bought in this browser without an account and refunded: a fact of the device, not of an account.
    const email = testEmail('md-refund');
    const guest = await legacyGuestOrder(p, version, testEmail('md-refund-guest'));
    orderIds.push(guest.orderId);
    expect((await payCheckout(p.fake, guest.checkoutId)).ok).toBe(true);
    expect(await until(async () => ((await view(guest.jar)).hasPass ? true : undefined), 15_000)).toBe(true);
    await refund(guest.orderId);
    // A signed-out visitor is told nothing about it...
    expect(await view(guest.jar)).toMatchObject({ hasPass: false });
    expect((await view(guest.jar)).passRefund).toBeUndefined();

    // ...and neither is the account that signs in here.
    expect((await signIn(p.h, p.redis, guest.jar, email)).status).toBe(200);
    expect((await view(guest.jar)).passRefund).toBeUndefined();
    // The account's own refund is shown to it...
    const bought = await buyPass(email, guest.jar);
    await refund(bought.orderId);
    expect(await view(guest.jar)).toMatchObject({ hasPass: false, passRefund: { status: 'refunded' } });
    // ...and is gone with it: the same browser and email sign up again.
    expect((await del(guest.jar)).status).toBe(200);
    expect((await signIn(p.h, p.redis, guest.jar, email)).status).toBe(200);
    const s = await view(guest.jar);
    expect(s.hasPass).toBe(false);
    expect(s.passRefund).toBeUndefined();
  });

  it('with Google linked: the Google row goes; that Google then signs in to a new account', async () => {
    const a = await account('google');
    const sub = `md-${RUN}-g`;
    const start = json(await call(a.jar, '/api/me/google', 'POST', { returnPath: '/account/' }));
    const url = String(start.value?.url);
    expect(url.startsWith(`${FAKE_OIDC_ISSUER}/`)).toBe(true);
    const back = new URL(await fakeGoogleLogin(url, { sub, email: testEmail('md-gmail'), emailVerified: true }));
    expect((await p.h.call(back.pathname + back.search, { jar: a.jar })).status).toBe(302);
    expect((await p.pool.query(`SELECT user_id::text AS u FROM user_accounts WHERE provider_id = 'google' AND account_id = $1`, [sub])).rows).toEqual([{ u: a.id }]);

    expect((await del(a.jar)).status).toBe(200);
    expect((await p.pool.query(`SELECT 1 FROM user_accounts WHERE account_id = $1 OR user_id::text = $2`, [sub, a.id])).rowCount).toBe(0);

    const jar = new CookieJar();
    const signInRes = json(await call(jar, '/api/auth/sign-in/social', 'POST', { returnPath: '/' }));
    const cb = new URL(await fakeGoogleLogin(String(signInRes.value?.url), { sub, email: testEmail('md-gmail'), emailVerified: true }));
    expect((await p.h.call(cb.pathname + cb.search, { jar })).status).toBe(302);
    const id = (await sessionOf(p.h, jar)).user?.id;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(id).not.toBe(a.id);
  });

  it('twice and on two devices: every session ends; a second call is unauthorized', async () => {
    const a = await account('twice');
    const other = new CookieJar();
    expect((await signIn(p.h, p.redis, other, a.email)).status).toBe(200);
    expect((await sessionOf(p.h, other)).user?.id).toBe(a.id);
    expect((await del(a.jar)).status).toBe(200);
    expect((await sessionOf(p.h, other)).user).toBeNull();
    const second = await del(a.jar);
    expect(second.status).toBe(401);
    expect(json(second).error?.code).toBe('unauthorized');
    expect((await del(other)).status).toBe(401);
  });

  it('a failing handler keeps the user (unavailable/erase-failed); a retry finishes', async () => {
    const a = await account('fail');
    const failing: SubjectDataRow = {
      capability: 'zz-failing',
      export: async () => null,
      erase: async () => {
        throw new Error('boom');
      },
      anonymise: async () => null,
    };
    p.h.deps.subjectData = [...subjectDataRegistry, failing];
    try {
      const r = await del(a.jar);
      expect(r.status).toBe(503);
      expect(json(r).error).toMatchObject({ code: 'unavailable', reason: 'erase-failed' });
      expect(await userExists(a.id)).toBe(true);
      expect((await sessionOf(p.h, a.jar)).user?.id).toBe(a.id);
    } finally {
      delete p.h.deps.subjectData;
    }
    expect((await del(a.jar)).status).toBe(200);
    expect(await userExists(a.id)).toBe(false);
  });

  it('no session → 401; a guest → 401', async () => {
    expect((await del(undefined)).status).toBe(401);
    const guest = new CookieJar();
    expect((await writeProbe(p.h, { jar: guest })).status).toBeLessThan(300);
    expect((await del(guest)).status).toBe(401);
  });

  it('a foreign Origin or none → 403 forbidden, nothing erased', async () => {
    const a = await account('origin');
    const foreign = await del(a.jar, { origin: 'https://evil.example' });
    expect(foreign.status).toBe(403);
    expect(json(foreign).error?.code).toBe('forbidden');
    const res = await p.h.call('/api/me/delete', { method: 'POST', body: {}, jar: a.jar, headers: { origin: '' } });
    expect(res.status).toBe(403);
    expect(await userExists(a.id)).toBe(true);
    // A body other than `{}` is refused as well.
    expect((await call(a.jar, '/api/me/delete', 'POST', { subject: a.id })).status).toBe(400);
    expect(await userExists(a.id)).toBe(true);
  });

  it('rate limited: 5 per 10 min per account', async () => {
    const a = await account('rate');
    p.h.deps.subjectData = [
      { capability: 'zz-failing', export: async () => null, erase: async () => Promise.reject(new Error('x')), anonymise: async () => null },
    ];
    try {
      for (let i = 0; i < 5; i++) expect((await del(a.jar)).status).toBe(503);
      const sixth = await del(a.jar);
      expect(sixth.status).toBe(429);
    } finally {
      delete p.h.deps.subjectData;
    }
  });
});

describe('GET /api/me/export', { timeout: 120_000 }, () => {
  it('an attachment with the account data and no tokens', async () => {
    const a = await account('export');
    const nick = `Zorya${RUN}`;
    const patched = await call(a.jar, '/api/me/profile', 'PATCH', { nick });
    expect(patched.status, patched.text).toBe(200);
    const r = await call(a.jar, '/api/me/export', 'GET');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('application/json');
    expect(r.headers.get('content-disposition')).toMatch(/^attachment; filename="time2fest-data-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(r.headers.get('cache-control')).toContain('no-store');
    const file = parseAccountExport(JSON.parse(r.text));
    expect(file).not.toBeNull();
    expect(Object.keys(file!.data).sort()).toEqual(
      subjectDataRegistry.filter((row) => !('declarative' in row)).map((row) => row.capability).sort(),
    );
    expect(file!.data.auth).toMatchObject({ email: a.email, methods: ['email'] });
    expect(file!.data.profile).toMatchObject({ nick });
    expect(file!.kept.map((k) => k.capability)).toContain('auth-codes');
    expect(r.text).not.toMatch(/token|password|secret/i);
    expect(r.text).not.toContain(a.id);
  });

  it('no session → 401; a guest → 401; rate limited', async () => {
    expect((await call(undefined, '/api/me/export', 'GET')).status).toBe(401);
    const guest = new CookieJar();
    expect((await writeProbe(p.h, { jar: guest })).status).toBeLessThan(300);
    expect((await call(guest, '/api/me/export', 'GET')).status).toBe(401);
    const a = await account('export-rate');
    for (let i = 0; i < 5; i++) expect((await call(a.jar, '/api/me/export', 'GET')).status).toBe(200);
    expect((await call(a.jar, '/api/me/export', 'GET')).status).toBe(429);
  });

  it('the device id of the sessions is part of the export (subject data), never another subject', async () => {
    const a = await account('export-dev');
    const file = parseAccountExport(JSON.parse((await call(a.jar, '/api/me/export', 'GET')).text))!;
    const auth = file.data.auth as { devices: string[] };
    expect(auth.devices.length).toBeGreaterThan(0);
    expect(await subjectOf(p.h, a.jar)).toBe(a.id);
  });
});

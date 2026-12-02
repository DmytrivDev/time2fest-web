/**
 * SPEC-17 W13 — own orders (AC-26, AC-27 publish, AC-28, AC-30, EC-2) on the worktree stack with the fake Creem:
 * the creating device and the account after the guest merge see the order; another device, another account, a random
 * and a malformed id get the same byte-identical 404; cancel of `pending` → `cancelled` (+ `order` event on the
 * account's channel), of `paid` → `conflict/already-paid`; `GET /api/me/orders?open=1` before and after `paid`.
 * SPEC-19: orders start only from a signed-in account; the guest cases use a legacy guest order (`legacyGuestOrder`).
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { signIn } from '../support/authClient';
import { testEmail } from '../support/testEmail';
import {
  legacyGuestOrder,
  newJar,
  paymentsHarness,
  resetCardTesting,
  resetFake,
  resetStartIpLimits,
  selectPass,
  signedInJar,
  startBody,
  subjectOf,
  type PaymentsHarness,
} from './payments-support';

let p: PaymentsHarness;
let version = 0;
const subjects: string[] = [];
const published: { cls: string; key: string | undefined; envelope: { type: string; data?: unknown } }[] = [];

type Jar = ReturnType<typeof newJar>;
/** An order of a signed-in account (a jar without one is signed in as `email` first, SPEC-19 AC-22). */
const startOrder = async (jar: Jar, email = testEmail('oa')) => {
  await signedInJar(p, email, jar);
  const res = await p.h.call('/api/checkout', { body: startBody(version), jar });
  expect(res.status).toBe(200);
  subjects.push(await subjectOf(p.h, jar));
  return ((await res.json()) as { value: { order: { id: string } } }).value.order.id;
};
const get = (path: string, jar: Jar) => p.h.call(path, { jar });
const setStatus = (id: string, status: string) => p.pool.query('UPDATE orders SET status = $2 WHERE id = $1::uuid', [id, status]);

beforeAll(async () => {
  p = await paymentsHarness();
  await resetCardTesting(p.h);
  version = await selectPass(p.h);
  const base = p.h.deps.realtime;
  p.h.deps.realtime = {
    ...(base ?? { random: {} as never, prefix: '' }),
    publisher: {
      publish: async (cls: string, key: string | undefined, envelope: { type: string; data?: unknown }) => {
        published.push({ cls, key, envelope });
        return { status: 'ok' };
      },
    } as never,
  };
}, 300_000);
beforeEach(async () => {
  await resetStartIpLimits(p.h);
  await resetFake(p.fake);
  published.length = 0;
});
afterAll(async () => {
  await p.pool.query('DELETE FROM orders WHERE subject = ANY($1::text[])', [subjects]);
  await p.close();
});

describe('order access', { timeout: 120_000 }, () => {
  it('the creating device sees it; others get one byte-identical 404 without email (AC-26)', async () => {
    const owner = newJar();
    const email = testEmail('oa-own');
    const id = await startOrder(owner, email);
    const mine = await get(`/api/orders/${id}`, owner);
    expect(mine.status).toBe(200);
    const value = ((await mine.json()) as { value: { id: string; status: string } }).value;
    expect(value).toMatchObject({ id, status: 'pending' });

    const strangerJar = newJar();
    await p.h.call('/api/_test/auth/write-probe', { body: {}, jar: strangerJar });
    subjects.push(await subjectOf(p.h, strangerJar));
    const accJar = newJar();
    expect((await signIn(p.h, p.redis, accJar, testEmail('oa-other'))).status).toBe(200);
    subjects.push(await subjectOf(p.h, accJar));

    const bodies: string[] = [];
    for (const [path, jar] of [
      [`/api/orders/${id}`, strangerJar],
      [`/api/orders/${id}`, accJar],
      [`/api/orders/${randomUUID()}`, owner],
      ['/api/orders/not-a-uuid', owner],
    ] as const) {
      const res = await get(path, jar);
      expect(res.status).toBe(404);
      bodies.push(await res.text());
    }
    expect(new Set(bodies).size).toBe(1);
    expect(bodies[0]).not.toContain('@');
    // Cancel of a foreign order is the same 404.
    const foreign = await p.h.call(`/api/orders/${id}/cancel`, { body: {}, jar: strangerJar });
    expect(foreign.status).toBe(404);
    expect(await foreign.text()).toBe(bodies[0]);
  });

  it('after the guest merge the account sees the order from another device (AC-26)', async () => {
    const email = testEmail('oa-merge');
    const first = newJar();
    expect((await signIn(p.h, p.redis, first, email)).status).toBe(200);
    const account = await subjectOf(p.h, first);
    subjects.push(account);

    const guest = newJar();
    const { orderId: id, subject } = await legacyGuestOrder(p, version, testEmail('oa-merge-g'), guest);
    subjects.push(subject);
    expect((await get(`/api/orders/${id}`, first)).status).toBe(404);
    expect((await signIn(p.h, p.redis, guest, email)).status).toBe(200);
    expect(await subjectOf(p.h, guest)).toBe(account);
    expect((await p.pool.query('SELECT account_id::text AS a FROM orders WHERE id = $1::uuid', [id])).rows[0]?.a).toBe(account);
    expect((await get(`/api/orders/${id}`, first)).status).toBe(200);
  });

  it('cancel: pending → cancelled with an `order` event on the account channel; paid → already-paid (AC-27, AC-28)', async () => {
    const jar = newJar();
    expect((await signIn(p.h, p.redis, jar, testEmail('oa-cancel'))).status).toBe(200);
    const account = await subjectOf(p.h, jar);
    const id = await startOrder(jar);
    published.length = 0;
    const res = await p.h.call(`/api/orders/${id}/cancel`, { body: {}, jar });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { value: { status: string } }).value.status).toBe('cancelled');
    expect(published).toHaveLength(1);
    expect(published[0]).toMatchObject({ cls: 'orders', key: account, envelope: { type: 'order', data: { type: 'order', order: { id, status: 'cancelled' } } } });
    // A repeat is a no-op.
    expect((await p.h.call(`/api/orders/${id}/cancel`, { body: {}, jar })).status).toBe(200);

    const paid = await startOrder(jar);
    await setStatus(paid, 'paid');
    const refused = await p.h.call(`/api/orders/${paid}/cancel`, { body: {}, jar });
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: { code: string; reason: string } }).error).toMatchObject({ code: 'conflict', reason: 'already-paid' });
    await setStatus(paid, 'refunded');
    expect((await p.h.call(`/api/orders/${paid}/cancel`, { body: {}, jar })).status).toBe(409);
  });

  it('a legacy guest order is not published (guests poll)', async () => {
    const jar = newJar();
    const { orderId: id, subject } = await legacyGuestOrder(p, version, testEmail('oa-guest'), jar);
    subjects.push(subject);
    published.length = 0;
    expect((await p.h.call(`/api/orders/${id}/cancel`, { body: {}, jar })).status).toBe(200);
    expect(published).toEqual([]);
  });

  it('GET /api/me/orders?open=1 lists open orders before paid and none after (AC-30, EC-2)', async () => {
    const jar = newJar();
    const id = await startOrder(jar);
    const before = await get('/api/me/orders?open=1', jar);
    expect(before.status).toBe(200);
    expect(((await before.json()) as { value: { id: string }[] }).value.map((o) => o.id)).toEqual([id]);
    await setStatus(id, 'paid');
    const status = await get(`/api/orders/${id}`, jar);
    expect(((await status.json()) as { value: { status: string } }).value.status).toBe('paid');
    const after = await get('/api/me/orders?open=1', jar);
    expect(((await after.json()) as { value: unknown[] }).value).toEqual([]);
    expect((await get('/api/me/orders', jar)).status).toBe(400);
  });
});

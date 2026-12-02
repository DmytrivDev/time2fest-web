/**
 * SPEC-19 AW3 / AC-25 — a pass bought earlier on this device without sign-in (SPEC-17 guest pass with `paymentEmail`)
 * attaches to the account when the guest signs in (the checkout card's sign-in = the SPEC-10 code sign-in), in that
 * same request, through the existing `linkGuest` / `attachOnSignIn`:
 * - a legacy guest order paid (signed `checkout.completed`) → code sign-in with a new email from that device → the pass is the
 *   new account's, the session has it, one active pass;
 * - a device pass whose email already has an account (made elsewhere, no pass) → code sign-in with that email from the
 *   device → the existing account gets the pass;
 * - a second sign-in changes nothing (same pass, still one active pass).
 * No production change: the test pins the mechanism the card relies on.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rightsOf } from '../../src/endpoints/deps';
import { DEVICE_COOKIE } from '../../src/platform/device';
import { signIn, writeProbe, type CookieJar } from '../support/authClient';
import { testEmail } from '../support/testEmail';
import {
  completedEvent,
  legacyGuestOrder,
  newJar,
  paymentsHarness,
  postWebhook,
  resetFake,
  resetStartIpLimits,
  selectPass,
  subjectOf,
  until,
  type PaymentsHarness,
} from './payments-support';

let p: PaymentsHarness;
let version = 0;
const orderIds: string[] = [];
const grants: string[] = [];
const subjects: string[] = [];

const session = async (jar: CookieJar) =>
  ((await (await p.h.call('/api/auth/get-session', { jar })).json()) as { value: { user: { id: string } | null; hasPass: boolean } }).value;
const activeOf = async (account: string) =>
  (await p.pool.query<{ id: string }>('SELECT id::text AS id FROM passes WHERE attached_user_id = $1::uuid AND revoked_at IS NULL', [account])).rows.map((r) => r.id);
const passById = async (grantRef: string) =>
  (await p.pool.query<{ id: string; account: string | null }>('SELECT id::text AS id, attached_user_id::text AS account FROM passes WHERE grant_ref = $1', [grantRef])).rows[0];

beforeAll(async () => {
  p = await paymentsHarness();
  version = await selectPass(p.h);
}, 300_000);
beforeEach(async () => {
  await resetStartIpLimits(p.h);
  await resetFake(p.fake);
});
afterAll(async () => {
  await p.pool.query('DELETE FROM payment_events WHERE order_id = ANY($1::uuid[])', [orderIds]);
  await p.pool.query('DELETE FROM passes WHERE grant_ref = ANY($1::text[])', [[...grants, ...orderIds.map((id) => `creem:${id}`)]]);
  await p.pool.query('DELETE FROM orders WHERE id = ANY($1::uuid[])', [orderIds]);
  await p.close();
});

describe('legacy guest device pass attaches on sign-in (AC-25)', { timeout: 120_000 }, () => {
  it('a paid legacy guest order → sign-in with a new email from that device → the new account has the pass; again → no change', async () => {
    const jar = newJar();
    const email = testEmail('psa-new');
    const o = await legacyGuestOrder(p, version, email, jar);
    orderIds.push(o.orderId);
    subjects.push(o.subject);
    expect((await postWebhook(p.h, completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId, email }))).status).toBe(200);
    const ref = `creem:${o.orderId}`;
    const granted = await until(async () => await passById(ref), 15_000);
    expect(granted, 'the legacy order was not granted').toBeDefined();
    expect(granted!.account).toBeNull();
    expect((await session(jar)).hasPass).toBe(true); // the device pass, before sign-in

    expect((await signIn(p.h, p.redis, jar, email)).status).toBe(200);
    const s = await session(jar);
    expect(s.user).not.toBeNull();
    const account = s.user!.id;
    subjects.push(account);
    expect(s.hasPass).toBe(true);
    expect((await passById(ref))!.account).toBe(account);
    expect(await activeOf(account)).toEqual([granted!.id]);

    // A second sign-in from the same device: nothing moves.
    expect((await signIn(p.h, p.redis, jar, email)).status).toBe(200);
    expect(await subjectOf(p.h, jar)).toBe(account);
    expect(await activeOf(account)).toEqual([granted!.id]);
    expect((await session(jar)).hasPass).toBe(true);
  });

  it('a device pass whose email already has an account → sign-in from the device → the existing account has the pass', async () => {
    const email = testEmail('psa-existing');
    const elsewhere = newJar();
    expect((await signIn(p.h, p.redis, elsewhere, email)).status).toBe(200);
    const account = await subjectOf(p.h, elsewhere);
    subjects.push(account);
    expect(await activeOf(account)).toEqual([]);

    const jar = newJar();
    expect((await writeProbe(p.h, { jar })).status).toBeLessThan(300);
    const device = jar.get(DEVICE_COOKIE);
    expect(device).toBeDefined();
    const ref = `psa-${randomUUID()}`;
    grants.push(ref);
    const grant = await rightsOf(p.h.deps).passes.grantPass({ holder: { device: device!, paymentEmail: email }, source: 'purchase', grantRef: ref });
    expect(grant.kind).toBe('granted');
    expect((await session(jar)).hasPass).toBe(true);

    expect((await signIn(p.h, p.redis, jar, email)).status).toBe(200);
    expect(await subjectOf(p.h, jar)).toBe(account);
    const pass = await passById(ref);
    expect(pass!.account).toBe(account);
    expect(await activeOf(account)).toEqual([pass!.id]);
    expect((await session(elsewhere)).hasPass).toBe(true);

    expect((await signIn(p.h, p.redis, jar, email)).status).toBe(200);
    expect(await activeOf(account)).toEqual([pass!.id]);
  });
});

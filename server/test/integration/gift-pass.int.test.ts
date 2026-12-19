/**
 * SPEC-26 — the gift pass over the fake Creem and synthetic signed events: a gift start (buyer with a pass, guest,
 * empty signature) with `metadata.gift` (AC-1, AC-2, AC-4); a paid gift is `ready`, the buyer gets no pass and ONE
 * `passGift` letter over repeated webhooks (AC-3, AC-12); the one-time claim, the same account again, `gift-used`,
 * `pass-owned` that keeps the link, a race of parallel claims (AC-6, AC-7); one `not_found` for unknown and unpaid tokens
 * and the lookup limit (AC-9); a refund before / after activation (AC-11); export and erase of both sides (AC-14);
 * no token, name or signature in the logs (AC-15).
 */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { rightsDbOf } from '../../src/auth/pool';
import type { MailService } from '../../src/mail/ports';
import { createGiftsSubjectData } from '../../src/gifts/subjectData';
import { freshIp, type CookieJar } from '../support/authClient';
import { testEmail } from '../support/testEmail';
import {
  completedEvent,
  fakeRequests,
  newJar,
  paymentsHarness,
  postWebhook,
  recordingMail,
  refundEvent,
  resetFake,
  resetStartIpLimits,
  selectPass,
  signedInJar,
  startBody,
  startOrder,
  until,
  type PaymentsHarness,
  type RecordingMail,
} from './payments-support';

let p: PaymentsHarness;
let version = 0;
let mail: RecordingMail;
let savedMail: unknown;
const orderIds: string[] = [];
const logs: string[] = [];

type Json = { ok: boolean; value?: Record<string, unknown> & { order?: { id: string; gift?: { id: string } } }; error?: { code: string; reason?: string } };
const json = async (res: Response) => (await res.json()) as Json;
const hasPass = async (jar: CookieJar) => ((await json(await p.h.call('/api/auth/get-session', { jar }))).value as { hasPass: boolean }).hasPass;
const gift = { recipientName: '  Таня ', signature: 'Мама й тато' };

async function startGift(email: string, jar: CookieJar = newJar(), over: Record<string, unknown> = {}) {
  await resetStartIpLimits(p.h);
  await signedInJar(p, email, jar);
  const res = await p.h.call('/api/checkout', { body: startBody(version, { gift, ...over }), jar });
  const body = await json(res);
  if (body.ok) orderIds.push(body.value!.order!.id);
  return { res, body, jar };
}

async function payOrder(orderId: string, times = 1): Promise<string> {
  const row = (await p.pool.query('SELECT creem_checkout_id FROM orders WHERE id = $1::uuid', [orderId])).rows[0] as { creem_checkout_id: string };
  const raw = completedEvent({ orderId, checkoutId: row.creem_checkout_id });
  for (let i = 0; i < times; i++) expect((await postWebhook(p.h, raw)).status).toBe(200);
  await until(async () => ((await p.pool.query(`SELECT 1 FROM gifts WHERE order_id = $1::uuid AND paid_at IS NOT NULL`, [orderId])).rowCount ? true : undefined), 5_000);
  return (await p.pool.query('SELECT creem_transaction_id FROM orders WHERE id = $1::uuid', [orderId])).rows[0].creem_transaction_id as string;
}

async function paidGift(tag: string) {
  const s = await startGift(testEmail(tag));
  expect(s.body.ok).toBe(true);
  const orderId = s.body.value!.order!.id;
  const tx = await payOrder(orderId);
  const token = (await p.pool.query('SELECT token FROM gifts WHERE order_id = $1::uuid', [orderId])).rows[0].token as string;
  return { orderId, token, tx, buyer: s.jar };
}

const lookup = (token: string, jar: CookieJar = newJar(), ip?: string) =>
  p.h.call('/api/gifts/lookup', { body: { token }, jar, ...(ip ? { ip } : {}) });
const claim = (token: string, jar: CookieJar) => p.h.call('/api/gifts/claim', { body: { token }, jar });
const recipient = (tag: string) => signedInJar(p, testEmail(tag), newJar());

beforeAll(async () => {
  p = await paymentsHarness();
  version = await selectPass(p.h);
  savedMail = p.h.deps.mail;
  for (const level of ['info', 'warn'] as const) {
    const orig = p.h.deps.log[level].bind(p.h.deps.log);
    vi.spyOn(p.h.deps.log, level).mockImplementation((f: Record<string, unknown>) => {
      logs.push(JSON.stringify(f));
      orig(f);
    });
  }
}, 300_000);
beforeEach(async () => {
  await resetFake(p.fake);
  await p.h.deps.redis.deleteByPrefix('rl:gift-');
  mail = recordingMail();
  p.h.deps.mail = mail as unknown as MailService;
});
afterAll(async () => {
  vi.restoreAllMocks();
  p.h.deps.mail = savedMail as MailService;
  await p.pool.query('DELETE FROM passes WHERE grant_ref = ANY($1::text[])', [orderIds.map((id) => `creem:${id}`)]);
  await p.pool.query('DELETE FROM gifts WHERE order_id = ANY($1::uuid[])', [orderIds]);
  await p.pool.query('DELETE FROM payment_events WHERE order_id = ANY($1::uuid[])', [orderIds]);
  await p.pool.query('DELETE FROM orders WHERE id = ANY($1::uuid[])', [orderIds]);
  await p.close();
});

describe('gift pass', { timeout: 120_000 }, () => {
  it('a buyer who has a pass starts a gift; Creem gets the pass product with metadata.gift (AC-1, AC-2, AC-4)', async () => {
    const own = await startOrder(p, version, testEmail('gift-owner'));
    orderIds.push(own.orderId);
    await postWebhook(p.h, completedEvent({ orderId: own.orderId, checkoutId: own.checkoutId }));
    expect(await until(async () => ((await hasPass(own.jar)) ? true : undefined), 5_000)).toBe(true);
    await resetFake(p.fake);
    const s = await startGift('', own.jar);
    expect(s.res.status).toBe(200);
    expect(s.body.value!.order!.gift?.id).toMatch(/^[0-9a-f-]{36}$/);
    const req = (await fakeRequests(p.fake)).find((r) => r.method === 'POST' && r.path === '/v1/checkouts');
    expect(req?.body?.metadata).toEqual({ orderId: s.body.value!.order!.id, gift: '1' });
    const row = (await p.pool.query('SELECT recipient_name, signature, paid_at FROM gifts WHERE order_id = $1::uuid', [s.body.value!.order!.id])).rows[0];
    expect(row).toMatchObject({ recipient_name: 'Таня', signature: 'Мама й тато', paid_at: null });
  });

  it('a guest is sent to sign in; name and signature are optional (AC-1, owner 2026-12-19)', async () => {
    await resetStartIpLimits(p.h);
    const guest = await p.h.call('/api/checkout', { body: startBody(version, { gift }), jar: newJar() });
    expect(guest.status).toBe(401);
    expect((await json(guest)).error?.reason).toBe('sign-in-required');
    const empty = await startGift(testEmail('gift-empty'), newJar(), { gift: { signature: ' \u200b ' } });
    expect(empty.res.status).toBe(200);
    const row = (await p.pool.query('SELECT recipient_name, signature FROM gifts WHERE order_id = $1::uuid', [empty.body.value!.order!.id])).rows[0];
    expect(row).toEqual({ recipient_name: null, signature: null });
    const bare = await startGift(testEmail('gift-bare'), newJar(), { gift: {} });
    expect(bare.res.status).toBe(200);
  });

  it('paid → ready, no pass for the buyer, one passGift letter over 3 webhooks, link in the list (AC-3, AC-5, AC-12)', async () => {
    const s = await startGift(testEmail('gift-paid'));
    const orderId = s.body.value!.order!.id;
    await payOrder(orderId, 3);
    expect((await p.pool.query('SELECT 1 FROM passes WHERE grant_ref = $1', [`creem:${orderId}`])).rowCount).toBe(0);
    expect(await hasPass(s.jar)).toBe(false);
    const letters = mail.sent.filter((m) => m.text.includes('/gift/#'));
    expect(letters).toHaveLength(1);
    expect(letters[0]!.subject).toContain('подарунок');
    const list = await json(await p.h.call('/api/me/gifts', { jar: s.jar }));
    const mine = (list.value as unknown as { orderId: string; status: string; link?: string }[]).find((g) => g.orderId === orderId);
    expect(mine?.status).toBe('ready');
    expect(mine?.link).toMatch(/\/uk\/gift\/#[A-Za-z0-9_-]{43}$/);
    expect(await json(await p.h.call('/api/me/gifts', { jar: await recipient('gift-stranger') }))).toEqual({ ok: true, value: [] });
  });

  it('one-time claim; same account again is fine; anybody else gets gift-used (AC-6)', async () => {
    const g = await paidGift('gift-once');
    expect(await json(await lookup(g.token))).toMatchObject({ ok: true, value: { status: 'ready', recipientName: 'Таня', signature: 'Мама й тато' } });
    const r1 = await recipient('gift-once-r1');
    expect(await json(await claim(g.token, r1))).toEqual({ ok: true, value: { status: 'activated' } });
    expect(await hasPass(r1)).toBe(true);
    expect((await claim(g.token, r1)).status).toBe(200);
    const r2 = await recipient('gift-once-r2');
    const second = await claim(g.token, r2);
    expect(second.status).toBe(409);
    expect((await json(second)).error?.reason).toBe('gift-used');
    expect((await json(await lookup(g.token))).value?.status).toBe('activated');
    expect((await p.pool.query('SELECT source FROM passes WHERE grant_ref = $1', [`creem:${g.orderId}`])).rows).toEqual([{ source: 'gift' }]);
  });

  it('a person with a pass keeps the link alive (AC-7)', async () => {
    const g = await paidGift('gift-owned');
    const own = await startOrder(p, version, testEmail('gift-owned-r'));
    orderIds.push(own.orderId);
    await postWebhook(p.h, completedEvent({ orderId: own.orderId, checkoutId: own.checkoutId }));
    await until(async () => ((await hasPass(own.jar)) ? true : undefined), 5_000);
    const res = await claim(g.token, own.jar);
    expect(res.status).toBe(409);
    expect((await json(res)).error?.reason).toBe('pass-owned');
    expect((await json(await lookup(g.token))).value?.status).toBe('ready');
  });

  it('a race of 5 accounts × 3 parallel claims gives exactly one pass (AC-6)', async () => {
    const g = await paidGift('gift-race');
    const jars = await Promise.all([1, 2, 3, 4, 5].map((i) => recipient(`gift-race-${i}`)));
    const res = await Promise.all(jars.flatMap((j) => [claim(g.token, j), claim(g.token, j), claim(g.token, j)]));
    const winners = new Set(jars.filter((_, i) => res.slice(3 * i, 3 * i + 3).some((r) => r.status === 200)));
    expect(winners.size).toBe(1);
    expect((await p.pool.query('SELECT count(*)::int AS n FROM passes WHERE grant_ref = $1 AND revoked_at IS NULL', [`creem:${g.orderId}`])).rows[0].n).toBe(1);
  });

  it('unknown and unpaid tokens are one not_found; the lookup is rate-limited (AC-9)', async () => {
    const s = await startGift(testEmail('gift-unpaid'));
    const pending = (await p.pool.query('SELECT token FROM gifts WHERE order_id = $1::uuid', [s.body.value!.order!.id])).rows[0].token as string;
    const a = await lookup(pending);
    const b = await lookup(randomBytes(32).toString('base64url'));
    expect(a.status).toBe(404);
    expect(await a.text()).toBe(await b.text());
    await p.h.deps.redis.deleteByPrefix('rl:gift-');
    // One client: the per-client limit keys on the daily fingerprint of its address (the test client draws a fresh one per call).
    const jar = newJar();
    const ip = freshIp();
    const codes: number[] = [];
    for (let i = 0; i < 21; i++) codes.push((await lookup(pending, jar, ip)).status);
    expect(codes.slice(0, 20).every((c) => c === 404)).toBe(true);
    expect(codes[20]).toBe(429);
  });

  it('refund before activation revokes the link; after activation it takes the recipient pass (AC-11)', async () => {
    const before = await paidGift('gift-refund-before');
    expect((await postWebhook(p.h, refundEvent({ transactionId: before.tx, orderId: before.orderId }))).status).toBe(200);
    await until(async () => ((await json(await lookup(before.token))).value?.status === 'revoked' ? true : undefined), 5_000);
    const r = await recipient('gift-refund-before-r');
    const refused = await claim(before.token, r);
    expect(refused.status).toBe(409);
    expect((await json(refused)).error?.reason).toBe('gift-revoked');
    expect(await hasPass(r)).toBe(false);

    const after = await paidGift('gift-refund-after');
    const r2 = await recipient('gift-refund-after-r');
    expect((await claim(after.token, r2)).status).toBe(200);
    expect((await postWebhook(p.h, refundEvent({ transactionId: after.tx, orderId: after.orderId }))).status).toBe(200);
    expect(await until(async () => ((await hasPass(r2)) ? undefined : true), 5_000)).toBe(true);
    const list = (await json(await p.h.call('/api/me/gifts', { jar: after.buyer }))).value as unknown as { orderId: string; status: string; refunded: boolean }[];
    expect(list.find((x) => x.orderId === after.orderId)).toMatchObject({ status: 'activated', refunded: true });
  });

  it('export and erase of the buyer and the recipient (AC-14); no token, name or signature in the logs (AC-15)', async () => {
    const g = await paidGift('gift-privacy');
    const r = await recipient('gift-privacy-r');
    await claim(g.token, r);
    const ids = (await p.pool.query('SELECT buyer_account_id::text AS b, activated_by::text AS a FROM gifts WHERE order_id = $1::uuid', [g.orderId])).rows[0] as { b: string; a: string };
    const handler = createGiftsSubjectData(() => rightsDbOf(p.h.deps), () => p.h.deps.clock.now());
    const buyerExport = (await handler.export(ids.b)) as { bought: { orderId: string; signature: string }[] };
    expect(buyerExport.bought.find((x) => x.orderId === g.orderId)?.signature).toBe('Мама й тато');
    expect(JSON.stringify(buyerExport)).not.toContain(g.token);
    const recExport = (await handler.export(ids.a)) as { received: unknown[] };
    expect(recExport.received).toHaveLength(1);
    await handler.erase(ids.b);
    await handler.erase(ids.a);
    const row = (await p.pool.query('SELECT buyer_account_id, recipient_name, signature, activated_by FROM gifts WHERE order_id = $1::uuid', [g.orderId])).rows[0];
    expect(row).toEqual({ buyer_account_id: null, recipient_name: null, signature: null, activated_by: null });
    const all = logs.join('\n');
    expect(all).not.toContain(g.token);
    expect(all).not.toContain('Мама й тато');
    expect(all).not.toContain('Таня');
  });
});

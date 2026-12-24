/**
 * SPEC-27 - the Streamer Pass over the fake Creem and synthetic signed events, and the invitation, card and directory
 * routes: a purchase gives the tier and a pass once over repeated webhooks (AC-1); the owner of a plain pass buys it and is
 * NOT refunded, an active streamer gets `pass-owned` (AC-2); refund and dispute in both orders of events, the $7 refund of
 * an active streamer heals the pass ([С3], AC-3); the sale needs its own selected product (AC-4); the own card, the channel
 * rules and the picture (AC-5, AC-6); the directory carries no account id and no email; the one-time code, its race and its
 * dead ends (AC-11, AC-12); operator actions (AC-14); export and erase (AC-15); no code in the logs.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { isStreamerDirectory, normalizeChannelUrl } from '@time2fest/contracts';
import { FAKE_STREAMER_PRODUCT_ID } from '../../../fakes/creem/server.mjs';
import { rightsDbOf } from '../../src/auth/pool';
import { TEST_DOOR_ACTOR } from '../../src/clock';
import { siteOf } from '../../src/endpoints/deps';
import { streamersOf } from '../../src/endpoints/paymentsWiring';
import type { MailService } from '../../src/mail/ports';
import type { InviteInput } from '../../src/domain/streamers/invites';
import { chooseProduct } from '../../src/site/service';
import { createStreamersSubjectData } from '../../src/streamers/subjectData';
import { freshIp, sessionOf, type CookieJar } from '../support/authClient';
import { testEmail } from '../support/testEmail';
import { BASE, ORIGIN } from './helpers';
import {
  completedEvent,
  fakeRequests,
  FAKE_PRODUCT_ID,
  newJar,
  orderRows,
  PASS_CENTS,
  paymentsHarness,
  postWebhook,
  recordingMail,
  refundEvent,
  resetFake,
  resetStartIpLimits,
  setSwitch,
  signedInJar,
  startBody,
  startOrder,
  until,
  type PaymentsHarness,
  type RecordingMail,
} from './payments-support';

const STREAMER_CENTS = 1900;
const run = Date.now().toString(36).slice(-5);
let p: PaymentsHarness;
let passVersion = 0;
let streamerVersion = 0;
let mail: RecordingMail;
let savedMail: unknown;
let seq = 0;
const logs: string[] = [];
const codes: string[] = [];
const accounts: string[] = [];

type Json = { ok: boolean; value?: Record<string, unknown>; error?: { code: string; reason?: string } };
const json = async (res: Response) => (await res.json()) as Json;
const reasonOf = async (res: Response) => (await json(res)).error?.reason;
const nickOf = (tag: string) => `${tag}${run}${(seq += 1)}`;

async function person(tag: string): Promise<{ jar: CookieJar; id: string }> {
  const jar = await signedInJar(p, testEmail(tag), newJar());
  const id = (await sessionOf(p.h, jar)).user!.id;
  accounts.push(id);
  return { jar, id };
}
const hasPass = async (jar: CookieJar) => ((await json(await p.h.call('/api/auth/get-session', { jar }))).value as { hasPass: boolean }).hasPass;
const me = async (jar: CookieJar) => (await json(await p.h.call('/api/me/streamer', { jar }))).value ?? null;
const setNick = async (jar: CookieJar, nick: string) => expect((await p.h.call('/api/me/profile', { method: 'PATCH', body: { nick }, jar })).status).toBe(200);

async function start(jar: CookieJar, over: Record<string, unknown> = {}) {
  await resetStartIpLimits(p.h);
  const res = await p.h.call('/api/checkout', { body: startBody(streamerVersion, { product: { kind: 'pass', tier: 'streamer' }, ...over }), jar });
  return { status: res.status, body: await json(res) };
}
async function openOrder(jar: CookieJar): Promise<string> {
  const s = await start(jar);
  expect(s.body.error).toBeUndefined();
  return (s.body.value!.order as { id: string }).id;
}
async function eventOf(orderId: string, over: { amount?: number; productId?: string } = {}): Promise<string> {
  const row = (await orderRows(p.pool, { id: orderId }))[0]!;
  return completedEvent({ orderId, checkoutId: String(row.creem_checkout_id), amount: STREAMER_CENTS, productId: FAKE_STREAMER_PRODUCT_ID, ...over });
}
const settled = (orderId: string, status: string) => until(async () => ((await orderRows(p.pool, { id: orderId }))[0]!.status === status ? true : undefined), 5_000);
async function buy(jar: CookieJar): Promise<{ orderId: string; tx: string }> {
  const orderId = await openOrder(jar);
  expect((await postWebhook(p.h, await eventOf(orderId))).status).toBe(200);
  expect(await until(async () => ((await me(jar)) !== null ? true : undefined), 5_000)).toBe(true);
  return { orderId, tx: String((await orderRows(p.pool, { id: orderId }))[0]!.creem_transaction_id) };
}
async function buyPlain(jar: CookieJar): Promise<{ orderId: string; tx: string }> {
  const o = await startOrder(p, passVersion, '', jar);
  await postWebhook(p.h, completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId }));
  expect(await until(async () => ((await hasPass(jar)) ? true : undefined), 5_000)).toBe(true);
  return { orderId: o.orderId, tx: String((await orderRows(p.pool, { id: o.orderId }))[0]!.creem_transaction_id) };
}
const activePasses = async (id: string) =>
  (await p.pool.query('SELECT grant_ref FROM passes WHERE attached_user_id::text = $1 AND revoked_at IS NULL', [id])).rows.map((r: { grant_ref: string }) => r.grant_ref);

const inviteRow = (over: Partial<InviteInput> = {}): InviteInput => {
  const nick = over.nick ?? nickOf('Inv');
  return { nick, platform: 'twitch', channelName: nick, channelUrl: normalizeChannelUrl(`https://twitch.tv/${nick}`)!, locale: 'en', ...over };
};
async function invite(over: Partial<InviteInput> = {}): Promise<{ code: string; row: InviteInput }> {
  const row = inviteRow(over);
  const [made] = await streamersOf(p.h.deps).importInvites([row], true);
  codes.push(made!.code!);
  return { code: made!.code!, row };
}
const lookup = (code: string, jar: CookieJar = newJar(), ip?: string) => p.h.call('/api/streamers/invite/lookup', { body: { code }, jar, ...(ip ? { ip } : {}) });
const claim = (code: string, jar: CookieJar) => p.h.call('/api/streamers/invite/claim', { body: { code }, jar });

async function directory() {
  const res = await p.h.call('/api/streamers');
  expect(res.status).toBe(200);
  const body = (await res.json()) as { value: { streamers: { nick: string; authorId: string; avatar?: string; online: boolean; channel?: { url: string } }[]; product?: unknown }; version: number };
  return { raw: JSON.stringify(body), value: body.value, version: body.version };
}
const inDirectory = async (nick: string) => (await directory()).value.streamers.find((s) => s.nick === nick);

/** A PNG header followed by filler (the server reads the header only). */
const png = (side = 256, size = 200): Buffer => {
  const b = Buffer.alloc(size, 7);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]).copy(b, 0);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(side, 16);
  b.writeUInt32BE(side, 20);
  return b;
};
const putAvatar = (jar: CookieJar, bytes: Buffer, headers: Record<string, string> = { origin: ORIGIN }, type = 'image/webp') =>
  p.h.dispatch(
    new Request(`${BASE}/api/me/streamer/avatar`, {
      method: 'PUT',
      body: new Uint8Array(bytes),
      headers: { 'content-type': type, 'x-t2f-edge': String(p.h.deps.env.vars.T2F_EDGE_SECRET), 'x-t2f-client': `${freshIp()};UA`, ...headers, ...jar.headers() },
    }),
  );

async function select(): Promise<void> {
  const site = siteOf(p.h.deps);
  await site.resetForTests?.();
  site.testProducts?.set([
    { id: FAKE_PRODUCT_ID, key: 'pass', price: { amount: PASS_CENTS, currency: 'USD' } },
    { id: FAKE_STREAMER_PRODUCT_ID, key: 'pass:streamer', price: { amount: STREAMER_CENTS, currency: 'USD' } },
  ]);
  for (const [key, productId] of [['pass', FAKE_PRODUCT_ID], ['pass:streamer', FAKE_STREAMER_PRODUCT_ID]] as const) {
    const r = await chooseProduct(site, null, TEST_DOOR_ACTOR, { key, productId, reason: 'spec-27 test' });
    if (!r.ok) throw new Error(`select ${key}: ${r.reason}`);
  }
  const { productSelections } = await site.store.read();
  passVersion = productSelections.pass!.priceVersion;
  streamerVersion = productSelections['pass:streamer']!.priceVersion;
}

beforeAll(async () => {
  p = await paymentsHarness();
  await select();
  savedMail = p.h.deps.mail;
  for (const level of ['info', 'warn', 'error'] as const) {
    const orig = p.h.deps.log[level].bind(p.h.deps.log);
    vi.spyOn(p.h.deps.log, level).mockImplementation((f: Record<string, unknown>) => {
      logs.push(JSON.stringify(f));
      orig(f);
    });
  }
}, 300_000);
beforeEach(async () => {
  await resetFake(p.fake);
  await p.h.deps.redis.deleteByPrefix('rl:streamer-');
  mail = recordingMail();
  p.h.deps.mail = mail as unknown as MailService;
});
afterAll(async () => {
  vi.restoreAllMocks();
  p.h.deps.mail = savedMail as MailService;
  await p.pool.query('DELETE FROM streamer_avatars WHERE account_id::text = ANY($1::text[])', [accounts]);
  await p.pool.query('DELETE FROM streamers WHERE account_id::text = ANY($1::text[])', [accounts]);
  await p.pool.query('DELETE FROM streamer_invites WHERE code = ANY($1::text[])', [codes]);
  await p.pool.query('DELETE FROM passes WHERE attached_user_id::text = ANY($1::text[])', [accounts]);
  await p.pool.query('DELETE FROM payment_events WHERE order_id IN (SELECT id FROM orders WHERE subject = ANY($1::text[]))', [accounts]);
  await p.pool.query('DELETE FROM orders WHERE subject = ANY($1::text[])', [accounts]);
  await p.close();
});

describe('buying the Streamer Pass', { timeout: 120_000 }, () => {
  it('paid → a pass and the tier, once over three webhooks; the order and the letter name it (AC-1)', async () => {
    const a = await person('st-buy');
    const orderId = await openOrder(a.jar);
    const sent = (await fakeRequests(p.fake)).find((r) => r.method === 'POST' && r.path === '/v1/checkouts');
    expect(sent?.body?.product_id).toBe(FAKE_STREAMER_PRODUCT_ID);
    const raw = await eventOf(orderId);
    for (let i = 0; i < 3; i += 1) expect((await postWebhook(p.h, raw)).status).toBe(200);
    expect(await settled(orderId, 'paid')).toBe(true);
    expect(await me(a.jar)).toEqual({ source: 'purchase', channel: null, avatar: null, hidden: false });
    expect(await activePasses(a.id)).toEqual([`creem:${orderId}`]);
    const order = (await json(await p.h.call(`/api/orders/${orderId}`, { jar: a.jar }))).value;
    expect(order).toMatchObject({ product: { kind: 'pass', tier: 'streamer' }, price: { amount: STREAMER_CENTS } });
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]!.text).toContain('Пас для стрімера');
  });

  it('the owner of a plain pass buys it, keeps the pass and is not refunded; a second one is pass-owned (AC-2)', async () => {
    const a = await person('st-plain');
    const plain = await buyPlain(a.jar);
    const { orderId } = await buy(a.jar);
    expect((await orderRows(p.pool, { id: orderId }))[0]).toMatchObject({ status: 'paid', internal: null, tier: 'streamer' });
    expect(await activePasses(a.id)).toEqual([`creem:${plain.orderId}`]);
    expect((await fakeRequests(p.fake)).filter((r) => r.path.includes('refund'))).toEqual([]);
    const again = await start(a.jar);
    expect(again).toMatchObject({ status: 409, body: { error: { reason: 'pass-owned' } } });
  });

  it('two paid streamer orders of one account: the second one is refunded, the tier stays with the first', async () => {
    const a = await person('st-two');
    const first = await openOrder(a.jar);
    const second = await openOrder(a.jar);
    await postWebhook(p.h, await eventOf(first));
    await settled(first, 'paid');
    await postWebhook(p.h, await eventOf(second));
    const flagged = await until(async () => {
      const r = (await orderRows(p.pool, { id: second }))[0]!;
      return r.refund_reason === null ? undefined : r;
    }, 5_000);
    expect(flagged).toMatchObject({ refund_reason: 'pass-owned' });
    expect(await activePasses(a.id)).toEqual([`creem:${first}`]);
    expect(await me(a.jar)).not.toBeNull();
  });

  it('a payment of the plain price for a streamer order is a mismatch: no tier', async () => {
    const a = await person('st-mismatch');
    const orderId = await openOrder(a.jar);
    await postWebhook(p.h, await eventOf(orderId, { amount: PASS_CENTS, productId: FAKE_PRODUCT_ID }));
    const row = await until(async () => {
      const r = (await orderRows(p.pool, { id: orderId }))[0]!;
      return r.refund_reason === null ? undefined : r;
    }, 5_000);
    expect(row).toMatchObject({ refund_reason: 'mismatch' });
    expect(await me(a.jar)).toBeNull();
    expect(await hasPass(a.jar)).toBe(false);
  });

  it('a gift of the Streamer Pass and a stale price are refused', async () => {
    const a = await person('st-gift');
    expect(await start(a.jar, { gift: { signature: 'Mom' } })).toMatchObject({ status: 400, body: { error: { code: 'validation' } } });
    expect(await start(a.jar, { priceVersion: streamerVersion + 1 })).toMatchObject({ status: 409, body: { error: { reason: 'price-changed' } } });
  });

  it('refund and dispute take the tier and the pass of the order (AC-3)', async () => {
    for (const type of ['refund.created', 'dispute.created'] as const) {
      const a = await person(`st-${type.slice(0, 6)}`);
      const { orderId, tx } = await buy(a.jar);
      const raw = refundEvent({ type, transactionId: tx, orderId, amount: STREAMER_CENTS });
      for (let i = 0; i < 2; i += 1) expect((await postWebhook(p.h, raw)).status).toBe(200);
      expect(await until(async () => ((await hasPass(a.jar)) ? undefined : true), 5_000), type).toBe(true);
      expect(await me(a.jar), type).toBeNull();
      expect(await activePasses(a.id), type).toEqual([]);
    }
  });

  it('a refund that arrives before the payment event leaves neither a tier nor a pass', async () => {
    const a = await person('st-early');
    const orderId = await openOrder(a.jar);
    const paid = await eventOf(orderId);
    await postWebhook(p.h, refundEvent({ transactionId: 'tran_early', orderId, checkoutId: 'ch_early', amount: STREAMER_CENTS }));
    expect(await settled(orderId, 'refunded')).toBe(true);
    await postWebhook(p.h, paid);
    expect(await me(a.jar)).toBeNull();
    expect(await hasPass(a.jar)).toBe(false);
  });

  it('refund of the $7 pass: the active streamer keeps a pass under the streamer grant; then the $19 refund takes it ([С3])', async () => {
    const a = await person('st-heal');
    const plain = await buyPlain(a.jar);
    const st = await buy(a.jar);
    await postWebhook(p.h, refundEvent({ transactionId: plain.tx, orderId: plain.orderId }));
    expect(await settled(plain.orderId, 'refunded')).toBe(true);
    expect(await until(async () => ((await activePasses(a.id))[0] === `creem:${st.orderId}` ? true : undefined), 5_000)).toBe(true);
    await postWebhook(p.h, refundEvent({ transactionId: st.tx, orderId: st.orderId, amount: STREAMER_CENTS }));
    expect(await until(async () => ((await activePasses(a.id)).length === 0 ? true : undefined), 5_000)).toBe(true);
    expect(await me(a.jar)).toBeNull();
  });

  it('refund of the $19 order of a plain-pass owner: the tier goes, the $7 pass stays', async () => {
    const a = await person('st-keep');
    const plain = await buyPlain(a.jar);
    const st = await buy(a.jar);
    await postWebhook(p.h, refundEvent({ transactionId: st.tx, orderId: st.orderId, amount: STREAMER_CENTS }));
    expect(await until(async () => ((await me(a.jar)) === null ? true : undefined), 5_000)).toBe(true);
    expect(await activePasses(a.id)).toEqual([`creem:${plain.orderId}`]);
  });

  it('the price is shown exactly while the start works; the public snapshot never has the key (AC-4)', async () => {
    const a = await person('st-sale');
    expect((await directory()).value.product).toEqual({ price: { amount: STREAMER_CENTS, currency: 'USD' }, priceVersion: streamerVersion });
    expect(await (await p.h.call('/api/site/state')).text()).not.toContain('pass:streamer');
    await setSwitch(p.h, 'pass', false);
    try {
      expect(await until(async () => ((await directory()).value.product === undefined ? true : undefined), 6_000, 250)).toBe(true);
      expect(await start(a.jar)).toMatchObject({ status: 503, body: { error: { reason: 'payments-off' } } });
    } finally {
      await setSwitch(p.h, 'pass', true);
    }
  });
});

describe('invitations', { timeout: 120_000 }, () => {
  it('lookup → claim: a pass, the nick into an empty profile, the channel; the same account again is fine (AC-11)', async () => {
    const i = await invite();
    const a = await person('st-inv');
    // Any letter case is the same code.
    expect((await json(await lookup(` ${i.code.toLowerCase()} `))).value).toEqual({ status: 'ready', nick: i.row.nick, channelName: i.row.channelName, mine: false });
    expect(await json(await claim(i.code, a.jar))).toEqual({ ok: true, value: { status: 'activated', nickApplied: true } });
    expect(await hasPass(a.jar)).toBe(true);
    expect(await me(a.jar)).toMatchObject({ source: 'invite', channel: { url: i.row.channelUrl } });
    expect((await claim(i.code, a.jar)).status).toBe(200);
    expect((await activePasses(a.id)).length).toBe(1);
    expect((await json(await lookup(i.code, a.jar))).value).toMatchObject({ status: 'used', mine: true });
    expect((await json(await lookup(i.code))).value).toMatchObject({ status: 'used', mine: false });
    // The owner's counter: every opened invitation page counts, the first time is kept.
    const seen = (await p.pool.query('SELECT opened_at::float8 AS at, opens FROM streamer_invites WHERE code = $1', [i.code])).rows[0];
    expect(seen.opens).toBe(3);
    expect(seen.at).toBeGreaterThan(0);
  });

  it('an active streamer always has a pass, and it wins over an old refund, also when the invitation was given out again', async () => {
    const i = await invite();
    const first = await person('st-again-1');
    expect((await claim(i.code, first.jar)).status).toBe(200);
    expect((await p.h.call('/api/me/delete', { body: {}, jar: first.jar })).status).toBe(200);
    // The operator opens the same invitation again: its grant ref is still taken by the erased pass of the first account.
    await p.pool.query('UPDATE streamer_invites SET used_at = NULL, used_by = NULL, erased_at = NULL, nick = $2 WHERE code = $1', [i.code, nickOf('Again')]);
    const second = await person('st-again-2');
    const plain = await buyPlain(second.jar);
    await postWebhook(p.h, refundEvent({ transactionId: plain.tx, orderId: plain.orderId }));
    expect(await until(async () => ((await hasPass(second.jar)) ? undefined : true), 5_000)).toBe(true);
    const session = async () => (await json(await p.h.call('/api/auth/get-session', { jar: second.jar }))).value as { passRefund?: unknown; passOn: unknown };
    expect((await session()).passRefund).toMatchObject({ status: 'refunded' });
    expect((await claim(i.code, second.jar)).status).toBe(200);
    expect(await activePasses(second.id)).toEqual([]);
    expect(await hasPass(second.jar)).toBe(true);
    expect(await session()).toMatchObject({ passOn: 'account' });
    expect((await session()).passRefund).toBeUndefined();
  });

  it('an own nick is never overwritten; another account gets invite-used; a guest is sent to sign in', async () => {
    const i = await invite();
    const a = await person('st-nick');
    const own = nickOf('Own');
    await setNick(a.jar, own);
    const guest = await claim(i.code, newJar());
    expect([guest.status, await reasonOf(guest)]).toEqual([401, 'sign-in-required']);
    expect((await json(await claim(i.code, a.jar))).value).toEqual({ status: 'activated', nickApplied: false });
    expect(((await json(await p.h.call('/api/me/profile', { jar: a.jar }))).value as { nick: string }).nick).toBe(own);
    const b = await person('st-other');
    const res = await claim(i.code, b.jar);
    expect([res.status, await reasonOf(res)]).toEqual([409, 'invite-used']);
    expect(await hasPass(b.jar)).toBe(false);
  });

  it('a race of 4 accounts x 3 parallel claims has one winner (AC-12)', async () => {
    const i = await invite();
    const people = await Promise.all([1, 2, 3, 4].map((n) => person(`st-race-${n}`)));
    const res = await Promise.all(people.flatMap((x) => [claim(i.code, x.jar), claim(i.code, x.jar), claim(i.code, x.jar)]));
    expect(people.filter((_, k) => res.slice(3 * k, 3 * k + 3).some((r) => r.status === 200))).toHaveLength(1);
    const owners = await Promise.all(people.map((x) => me(x.jar)));
    expect(owners.filter((x) => x !== null)).toHaveLength(1);
    expect((await Promise.all(people.map((x) => activePasses(x.id)))).flat()).toHaveLength(1);
  });

  it('a buyer who is a streamer keeps the code unused for somebody else', async () => {
    const i = await invite();
    const a = await person('st-owned');
    await buy(a.jar);
    const res = await claim(i.code, a.jar);
    expect([res.status, await reasonOf(res)]).toEqual([409, 'streamer-owned']);
    expect((await json(await lookup(i.code))).value?.status).toBe('ready');
  });

  it('unknown and malformed codes are one not_found; the lookup is rate-limited (AC-12)', async () => {
    const a = await lookup('ZZZZ2222');
    const b = await lookup('nope');
    expect([a.status, b.status]).toEqual([404, 404]);
    expect(await a.text()).toBe(await b.text());
    const ip = freshIp();
    const got: number[] = [];
    for (let k = 0; k < 21; k += 1) got.push((await lookup('ZZZZ2222', newJar(), ip)).status);
    expect(got.slice(0, 20).every((c) => c === 404)).toBe(true);
    expect(got[20]).toBe(429);
  });

  it('import: a dry run writes nothing, a repeat makes no new code (AC-10); an expired season refuses the claim', async () => {
    const svc = streamersOf(p.h.deps);
    const row = inviteRow();
    expect(await svc.importInvites([row], false)).toEqual([{ input: row, code: null, created: true }]);
    const [first] = await svc.importInvites([row], true);
    codes.push(first!.code!);
    const [second] = await svc.importInvites([{ ...row, nick: 'Changed' }], true);
    expect(second).toMatchObject({ code: first!.code, created: false });
    expect((await p.pool.query('SELECT count(*)::int AS n FROM streamer_invites WHERE code = $1', [first!.code])).rows[0].n).toBe(1);
    await p.pool.query(`UPDATE streamer_invites SET season = '2020-21' WHERE code = $1`, [first!.code]);
    expect((await json(await lookup(first!.code!))).value?.status).toBe('expired');
    const a = await person('st-expired');
    expect(await reasonOf(await claim(first!.code!, a.jar))).toBe('invite-expired');
    expect((await svc.inviteLog()).find((l) => l.code === first!.code)).toMatchObject({ status: 'expired', activatedAt: null });
  });
});

describe('card, picture, directory', { timeout: 120_000 }, () => {
  it('a non-streamer gets not-streamer everywhere (AC-5)', async () => {
    const a = await person('st-none');
    expect(await me(a.jar)).toBeNull();
    for (const res of [
      await p.h.call('/api/me/streamer', { method: 'PATCH', body: { channel: null }, jar: a.jar }),
      await p.h.call('/api/me/streamer/beat', { body: {}, jar: a.jar }),
      await putAvatar(a.jar, png()),
      await p.h.call('/api/me/streamer/avatar', { method: 'DELETE', jar: a.jar }),
    ]) {
      expect([res.status, await reasonOf(res)]).toEqual([403, 'not-streamer']);
    }
  });

  it('channel, picture, beat and the public entry without an account id or an email (AC-5, AC-6)', async () => {
    const i = await invite({ nick: nickOf('Dir') });
    const a = await person('st-dir');
    await claim(i.code, a.jar);
    const patch = (channel: unknown) => p.h.call('/api/me/streamer', { method: 'PATCH', body: { channel }, jar: a.jar });
    for (const url of ['ftp://twitch.tv/x', 'javascript:alert(1)', 'https://user:pw@twitch.tv/x', 'https://twitch.tv:8443/x']) {
      const res = await patch({ name: 'Channel', url, platform: 'twitch' });
      expect([res.status, await reasonOf(res)], url).toEqual([400, 'channel-url']);
    }
    // An http address is stored as https (the contract's normalisation), never as http.
    expect((await json(await patch({ name: 'My channel', url: 'http://twitch.tv/mine', platform: 'twitch' }))).value).toMatchObject({ channel: { url: 'https://twitch.tv/mine' } });
    expect((await patch({ name: 'My channel', url: 'https://www.youtube.com/@mine', platform: 'youtube' })).status).toBe(200);

    const up = await putAvatar(a.jar, png());
    expect(up.status).toBe(200);
    const avatar = (await json(up)).value!.avatar as string;
    const got = await p.h.call(avatar);
    expect(got.status).toBe(200);
    // The type comes from the bytes, not from the declared `image/webp`.
    expect(got.headers.get('content-type')).toBe('image/png');
    expect(got.headers.get('cache-control')).toBe('public, max-age=3600');
    expect(got.headers.get('x-content-type-options')).toBe('nosniff');
    expect(got.headers.get('set-cookie')).toBeNull();
    expect(Buffer.from(await got.arrayBuffer()).equals(png())).toBe(true);

    expect((await p.h.call('/api/me/streamer/beat', { body: {}, jar: a.jar })).status).toBe(200);
    const entry = await until(async () => {
      const e = await inDirectory(i.row.nick);
      return e?.online ? e : undefined;
    }, 6_000, 250);
    expect(entry).toMatchObject({ avatar, online: true, channel: { url: 'https://www.youtube.com/@mine' } });
    const dir = await directory();
    expect(isStreamerDirectory(dir.value)).toBe(true);
    expect(typeof dir.version).toBe('number');
    expect(dir.raw).not.toContain(a.id);
    expect(dir.raw).not.toContain('@example');

    // A new picture has a new address, the old one is gone.
    const next = (await json(await putAvatar(a.jar, png(128)))).value!.avatar as string;
    expect(next).not.toBe(avatar);
    expect((await p.h.call(avatar)).status).toBe(404);
    const gone = await p.h.call('/api/me/streamer/avatar', { method: 'DELETE', jar: a.jar });
    expect((await json(gone)).value?.avatar).toBeNull();
    expect((await p.h.call(next)).status).toBe(404);
  });

  it('an SVG, a big picture and too many bytes are refused; a foreign Origin too', async () => {
    const i = await invite();
    const a = await person('st-img');
    await claim(i.code, a.jar);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect/></svg>'.padEnd(200));
    expect(await reasonOf(await putAvatar(a.jar, svg, undefined, 'image/png'))).toBe('avatar-type');
    expect(await reasonOf(await putAvatar(a.jar, png(1024)))).toBe('avatar-size');
    expect(await reasonOf(await putAvatar(a.jar, png(256, 90_000)))).toBe('avatar-size');
    expect((await putAvatar(a.jar, png(256, 200_000))).status).toBe(413);
    expect((await putAvatar(a.jar, png(), { origin: 'https://evil.example' })).status).toBe(403);
    expect(await me(a.jar)).toMatchObject({ avatar: null });
  });

  it('hide, unhide, clear-avatar and revoke act at once (AC-14); a revoked code cannot be claimed again', async () => {
    const svc = streamersOf(p.h.deps);
    const i = await invite({ nick: nickOf('Mod') });
    const a = await person('st-mod');
    await claim(i.code, a.jar);
    const avatar = (await json(await putAvatar(a.jar, png()))).value!.avatar as string;
    expect(await inDirectory(i.row.nick)).toBeDefined();
    expect(await svc.setHidden(i.row.nick, true)).toBe('done');
    expect(await inDirectory(i.row.nick)).toBeUndefined();
    expect((await p.h.call(avatar)).status).toBe(404);
    const own = await p.h.call(avatar, { jar: a.jar });
    expect([own.status, own.headers.get('cache-control')]).toEqual([200, 'private, no-store']);
    expect(await me(a.jar)).toMatchObject({ hidden: true });
    expect(await svc.setHidden(i.row.nick.toUpperCase(), false)).toBe('done');
    expect(await inDirectory(i.row.nick)).toMatchObject({ avatar });
    expect(await svc.clearAvatar(i.row.nick)).toBe('done');
    expect((await p.h.call(avatar)).status).toBe(404);
    expect(await svc.revoke(i.row.nick)).toBe('done');
    expect(await me(a.jar)).toBeNull();
    expect(await hasPass(a.jar)).toBe(false);
    expect(await reasonOf(await claim(i.code, a.jar))).toBe('invite-revoked');
    expect(await svc.revoke('nobody-has-this')).toBe('not-found');
  });

  it('a banned account and an account without a nick are not listed', async () => {
    const i = await invite({ nick: nickOf('Ban') });
    const a = await person('st-ban');
    await claim(i.code, a.jar);
    await until(async () => await inDirectory(i.row.nick), 6_000, 250);
    await p.pool.query(`INSERT INTO bans (kind, subject_id, created_at, created_by) VALUES ('account', $1, now(), 'test')`, [a.id]);
    expect(await until(async () => ((await inDirectory(i.row.nick)) === undefined ? true : undefined), 6_000, 250)).toBe(true);
    await p.pool.query(`DELETE FROM bans WHERE kind = 'account' AND subject_id = $1`, [a.id]);
    await until(async () => await inDirectory(i.row.nick), 6_000, 250);
    await p.pool.query('UPDATE profiles SET nick = NULL, nick_key = NULL WHERE subject_id = $1', [a.id]);
    expect(await until(async () => ((await inDirectory(i.row.nick)) === undefined ? true : undefined), 6_000, 250)).toBe(true);
  });

  it('export has the channel, the picture and the invitation without its code; erase leaves nothing personal (AC-15)', async () => {
    const i = await invite();
    const a = await person('st-privacy');
    await claim(i.code, a.jar);
    await putAvatar(a.jar, png());
    const h = createStreamersSubjectData(() => rightsDbOf(p.h.deps), () => p.h.deps.clock.now());
    const out = (await h.export(a.id)) as { streamer: unknown; picture: { base64: string }; invitations: unknown[] };
    expect(out.streamer).toMatchObject({ source: 'invite', channel: { url: i.row.channelUrl } });
    expect(Buffer.from(out.picture.base64, 'base64').equals(png())).toBe(true);
    expect(out.invitations).toHaveLength(1);
    expect(JSON.stringify(out)).not.toContain(i.code);
    await h.erase(a.id);
    expect((await p.pool.query('SELECT 1 FROM streamers WHERE account_id = $1::uuid', [a.id])).rowCount).toBe(0);
    expect((await p.pool.query('SELECT 1 FROM streamer_avatars WHERE account_id = $1::uuid', [a.id])).rowCount).toBe(0);
    expect((await p.pool.query('SELECT nick, channel_url, used_by FROM streamer_invites WHERE code = $1', [i.code])).rows[0]).toEqual({ nick: '', channel_url: null, used_by: null });
    expect((await lookup(i.code)).status).toBe(404);
  });

  it('no code reaches the logs (NFR-1)', () => {
    const all = logs.join('\n');
    for (const code of codes) expect(all).not.toContain(code);
  });
});

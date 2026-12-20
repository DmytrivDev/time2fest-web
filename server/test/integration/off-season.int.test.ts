/**
 * SPEC-22a P4 — off-season (FR-OFF-01): the virtual clock on 15 February of the season after the holiday.
 * - AC-28: site state and catalog are served; a guest is made and code sign-in works; the cabinet (`/api/me/*`) answers;
 *   a pass checkout starts against the fake Creem and the paid pass belongs to the NEXT holiday (FR-ID-15) and is active
 *   at once; passport and rating views answer; the owner's admin overview answers; chat send is accepted with the same
 *   moderation path, and the room switch closes it (`chat-closed`).
 * - AC-29: a stamp claim is refused with `conflict/claim-closed`, an event rating with `conflict/closed`; the season
 *   moments hold no reminder after the clock (nothing is scheduled to send).
 * The catalog is a stubbed one-zone season (like the presence and rating suites), so the windows are known.
 */
import { randomBytes } from 'node:crypto';
import { seasonMoments } from '@time2fest/rules/time';
import type { Payload } from 'payload';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPayloadMomentSource } from '../../src/adapters/payloadMoments';
import type { StoredCatalog } from '../../src/catalog/ports';
import { getDeps, payloadOf, seedStoreOf } from '../../src/container';
import { nextSeasonKey, passSeason } from '../../src/domain/rights/passSeason';
import { seasonCtxOf } from '../../src/endpoints/deps';
import { baseSeedRows, runSeed } from '../../src/seed/index';
import { CookieJar, freshIp, signIn, writeProbe } from '../support/authClient';
import { testEmail } from '../support/testEmail';
import { buildChatHarness, chatGuest, cleanSubjects, send, type ChatHarness } from './chat-support';
import { makeAdmin, personMark, removeAdmins, rest, sessionCookie } from './payload-rest';
import {
  completedEvent,
  paymentsHarness,
  postWebhook,
  resetFake,
  selectPass,
  startOrder,
  subjectOf,
  until,
  type PaymentsHarness,
} from './payments-support';

const run = randomBytes(3).toString('hex');
const SEASON = `t22o-${run}`;
const started = new Date();
const M = Date.parse('2027-01-01T00:00:00Z');
const FEB15 = Date.parse('2027-02-15T12:00:00Z');
const EV = `ev-${run}`;
const stored: StoredCatalog = {
  season: { id: '1', key: SEASON, generatedAt: '2026-11-01T00:00:00Z', tzdbVersion: '2026f' },
  zones: [{ zoneId: 'za', midnightUtc: new Date(M).toISOString() }],
  countries: [{ iso: 'AA', illustrationId: 'ill-aa' }],
  cities: [{ cityId: 'c1', countryIso: 'AA', zoneId: 'za', name: { uk: 'City' } }],
  events: [{ eventId: EV, countryIso: 'AA', cityId: 'c1', zoneId: 'za', midnightUtc: new Date(M).toISOString(), slot: 'midnight', isMainCelebration: true, type: 'show' }],
  traditions: [],
};
const live = [{ eventId: EV, zoneId: 'za', moment: M, nonMidnight: false, hidden: false }];

describe('off-season admin (AC-28)', { timeout: 120_000 }, () => {
  const OWNER = `off-owner-${run}@example.com`;
  const PASSWORD = 'off-season-password-0001'; // check-secrets: allow test fake
  let payload: Payload;
  beforeAll(async () => {
    const deps = getDeps();
    payload = await payloadOf(deps)();
    await runSeed(seedStoreOf(deps), baseSeedRows());
    await makeAdmin(payload, OWNER, PASSWORD, 'owner');
  });
  afterAll(async () => {
    if (payload) await removeAdmins(payload, [OWNER]);
  });
  it('the owner overview answers on 15 February', async () => {
    const owner = { cookie: await sessionCookie(payload, OWNER, PASSWORD), ...personMark() };
    const res = await rest('GET', '/ops/overview', { headers: owner });
    expect(res.status, await res.clone().text()).toBe(200);
  });
});

describe('off-season chat (AC-28)', { timeout: 120_000 }, () => {
  let c: ChatHarness;
  const made: string[] = [];
  beforeAll(async () => {
    c = await buildChatHarness();
    await c.advance(FEB15 - c.now());
  }, 60_000);
  afterAll(async () => {
    c.setSwitches({ chat: true, chatRooms: {} });
    await cleanSubjects(c, made, started);
    await c.pool.end();
    await c.close();
  });
  it('chat send is accepted with the normal moderation; the room switch closes the room', async () => {
    const p = await chatGuest(c, 'offs', made);
    c.setVerdict('allow');
    const ok = await send(c, p, { room: 'world', text: `off season ${run}` });
    expect(ok.status).toBe(200);
    expect(c.verdicts.some((v) => v.text.includes(run))).toBe(true);
    c.setVerdict('block');
    await c.advance(3_000);
    const blocked = await send(c, p, { room: 'world', text: `bad words ${run}` });
    // The verdict still decides: a blocked text does not come out like an allowed one.
    expect(blocked.ok === false || blocked.value?.moderation !== ok.value?.moderation).toBe(true);
    c.setVerdict('allow');
    c.setSwitches({ chatRooms: { world: false } });
    await c.advance(3_000);
    const closed = await send(c, p, { room: 'world', text: `closed ${run}` });
    expect(closed.status).toBe(503);
    expect(closed.error).toEqual({ code: 'unavailable', reason: 'chat-closed' });
  });
});

describe('off-season, 15 February (AC-28, AC-29)', { timeout: 300_000 }, () => {
  let p: PaymentsHarness;
  const orderIds: string[] = [];
  const subjects: string[] = [];
  const setClock = async (at: number) => expect((await p.h.call('/api/_test/clock', { body: { at, frozen: true } })).status).toBe(200);
  const json = async (res: Response) => (await res.json()) as { ok: boolean; value?: Record<string, unknown>; error?: { code: string; reason?: string } };

  beforeAll(async () => {
    p = await paymentsHarness((deps) => {
      deps.catalogStore = { read: async () => stored };
      deps.live = { ...deps.live!, events: { events: async () => live } };
    });
    // The site snapshot reads the season catalog of the database: seed it (idempotent), like the overview suite.
    await runSeed(seedStoreOf(getDeps()), baseSeedRows());
    await selectPass(p.h);
    await setClock(FEB15);
  }, 300_000);

  afterAll(async () => {
    await p.h.call('/api/_test/clock', { body: { at: Date.now(), speed: 1, frozen: false } });
    await p.pool.query('DELETE FROM stamps WHERE season = $1', [SEASON]);
    await p.pool.query('DELETE FROM passes WHERE grant_ref = ANY($1::text[])', [orderIds.map((id) => `creem:${id}`)]);
    await p.pool.query('DELETE FROM payment_events WHERE order_id = ANY($1::uuid[])', [orderIds]);
    await p.pool.query('DELETE FROM orders WHERE subject = ANY($1::text[])', [subjects]);
    await p.pool.query('DELETE FROM users WHERE created_at >= $1 AND email LIKE $2', [started, '%off-%']);
    await p.close();
  });

  it('AC-28: site state, catalog, guest, code sign-in and the cabinet answer', async () => {
    const state = await p.h.call('/api/site/state', { method: 'GET' });
    expect(state.status, await state.clone().text()).toBe(200);
    const catalog = await p.h.call('/api/catalog', { method: 'GET' });
    expect(catalog.status).toBe(200);
    const guestJar = new CookieJar();
    expect((await writeProbe(p.h, { jar: guestJar, ip: freshIp() })).status).toBe(200);
    const jar = new CookieJar();
    expect((await signIn(p.h, p.redis, jar, testEmail('off-signin'))).status).toBe(200);
    subjects.push(await subjectOf(p.h, jar));
    expect((await p.h.call('/api/me/profile', { method: 'GET', jar })).status).toBe(200);
    expect((await p.h.call('/api/me/stamps', { method: 'GET', jar })).status).toBe(200);
    expect((await p.h.call('/api/me/rating-votes', { method: 'GET', jar })).status).toBe(200);
    expect((await p.h.call('/api/rating', { method: 'GET' })).status).toBe(200);
  });

  it('AC-28, AC-31: a pass bought on 15 February belongs to the next holiday and is active at once', async () => {
    const ctx = seasonCtxOf(p.h.deps);
    const next = nextSeasonKey(ctx.currentKey);
    expect(passSeason(FEB15, ctx)).toBe(next);
    await resetFake(p.fake);
    const version = await selectPass(p.h);
    const o = await startOrder(p, version, testEmail('off-pass'));
    orderIds.push(o.orderId);
    subjects.push(o.subject);
    // Paid on 15 February: the Creem event carries that instant (the fake's own deliveries carry the real time).
    const paid = await postWebhook(p.h, completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId, createdAt: FEB15, email: o.email }));
    expect(paid.status).toBe(200);
    const pass = await until(async () => (await p.pool.query('SELECT season FROM passes WHERE grant_ref = $1', [`creem:${o.orderId}`])).rows[0] as { season: string } | undefined, 15_000);
    expect(pass?.season).toBe(next);
    const session = (await json(await p.h.call('/api/auth/get-session', { method: 'GET', jar: o.jar }))).value as { hasPass: boolean };
    expect(session.hasPass).toBe(true);
  });

  it('AC-29: stamp claim and event rating are refused with the out-of-window codes', async () => {
    const jar = new CookieJar();
    const ip = freshIp();
    const probe = await writeProbe(p.h, { jar, ip });
    const subject = ((await probe.json()) as { value: { subject: string } }).value.subject;
    const claim = await p.h.call('/api/me/stamps', { body: { eventId: EV, source: 'tv', at: M }, jar, ip });
    expect(claim.status).toBe(409);
    expect((await json(claim)).error).toMatchObject({ code: 'conflict', reason: 'claim-closed' });
    // A stamp of the holiday (granted then): the vote is still refused, by the closed window.
    await p.pool.query(
      `INSERT INTO stamps (subject_id, season, event_id, granted_at, presence_source, grant_kind, issued_at) VALUES ($1, $2, $3, $4, 'tv', 'presence', $4) ON CONFLICT DO NOTHING`,
      [subject, SEASON, EV, String(M + 20_000)],
    );
    const vote = await p.h.call(`/api/me/rating-votes/${EV}`, { method: 'PUT', body: { stars: 4 }, jar, ip });
    expect(vote.status).toBe(409);
    expect((await json(vote)).error).toMatchObject({ code: 'conflict', reason: 'closed' });
    expect((await p.pool.query('SELECT 1 FROM rating_votes WHERE season = $1', [SEASON])).rowCount).toBe(0);
  });

  it('AC-29: no reminder is left to schedule after the clock', async () => {
    const source = createPayloadMomentSource({ payload: payloadOf(p.h.deps), catalog: { read: async () => stored } });
    const all = seasonMoments(await source.load());
    expect(all.length).toBeGreaterThan(0);
    expect(all.filter((m) => m.at > FEB15)).toEqual([]);
  });
});

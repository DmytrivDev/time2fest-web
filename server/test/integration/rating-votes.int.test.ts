/**
 * SPEC-19 W45 - votes, board, merge and subject data of the rating through the real pipeline (in-process dispatcher,
 * this slot's Postgres and Redis, the test clock; the catalog and the patched moments are stubbed so the windows are
 * known; stamps are inserted as rows, the claim path itself is covered by `presence-claim`):
 * AC-41 (one vote per subject and event, a repeat replaces), AC-42 (`forbidden/no-stamp`), AC-43/AC-44 (window edges
 * +/- Δ), AC-45 (`forbidden/not-rated`), AC-46 (schema and unknown event), AC-47 (board: public, cached, weighted
 * places; `mine`), AC-50 (merge: the later vote wins, idempotent; export; erase -> next board without it), NFR-11,
 * S19-21 (at most 10 distinct voters per event from one client per hour; re-votes free; another client unaffected).
 */
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { weightedScore } from '@time2fest/rules/rating';
import { SERVER_CLOCK_TOLERANCE_MS as DELTA } from '@time2fest/rules/time';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StoredCatalog } from '../../src/catalog/ports';
import { runSubjectDataInScope } from '../../src/auth/subjectData';
import { ratingOf } from '../../src/endpoints/deps';
import { presenceOf } from '../../src/endpoints/deps';
import { authLinkRegistry } from '../../src/registries/authLinks';
import { subjectDataRegistry } from '../../src/registries/subjectData';
import { buildAuthHarness, CookieJar, freshIp, writeProbe, type AuthHarness } from '../support/authClient';
import { ownRedis } from './helpers';
import { emailOf, signedIn } from './notifications-support';

const redis = ownRedis();
const run = randomBytes(3).toString('hex');
const SEASON = `t19r-${run}`;
const started = new Date();
const M = Date.parse('2026-12-31T22:00:00Z');
const M2 = M + 3_600_000;
const CLOSE = M2 + 12 * 3_600_000;
const ev = (n: string) => `${n}-${run}`;
const R1 = ev('r1');
const R2 = ev('r2');
const R3 = ev('r3'); // rateable, nobody votes
const NR = ev('nr'); // not a main celebration
const CD = ev('cd'); // main, countdown-only

const row = (eventId: string, zoneId: string, m: number, main: boolean, type = 'show') => ({
  eventId, countryIso: 'AA', cityId: 'c1', zoneId, midnightUtc: new Date(m).toISOString(), slot: 'midnight', isMainCelebration: main, type,
});
const stored: StoredCatalog = {
  season: { id: '1', key: SEASON, generatedAt: '2026-11-01T00:00:00Z', tzdbVersion: '2026f' },
  zones: [
    { zoneId: 'za', midnightUtc: new Date(M).toISOString() },
    { zoneId: 'zb', midnightUtc: new Date(M2).toISOString() },
  ],
  countries: [{ iso: 'AA', illustrationId: 'ill-aa' }],
  cities: [{ cityId: 'c1', countryIso: 'AA', zoneId: 'za', name: { uk: 'City' } }],
  events: [row(R1, 'za', M, true), row(R2, 'zb', M2, true), row(R3, 'zb', M2, true), row(NR, 'za', M, false), row(CD, 'za', M, true, 'countdown-only')],
  traditions: [],
};
const live = stored.events.map((e) => ({ eventId: e.eventId as string, zoneId: e.zoneId as string, moment: Date.parse(e.midnightUtc as string), nonMidnight: false, hidden: false }));

const logs: Record<string, unknown>[] = [];
const made: string[] = [];
let pool: pg.Pool;
let h: AuthHarness;

const setClock = async (at: number) => expect((await h.call('/api/_test/clock', { body: { at, frozen: true } })).status).toBe(200);
interface Who { jar: CookieJar; ip: string; subject: string }
async function guest(at?: string): Promise<Who> {
  const jar = new CookieJar();
  const ip = at ?? freshIp();
  const res = await writeProbe(h, { jar, ip });
  expect(res.status).toBe(200);
  const subject = ((await res.json()) as { value: { subject: string } }).value.subject;
  made.push(subject);
  return { jar, ip, subject };
}
const stamp = (subject: string, eventId: string, m = M) =>
  pool.query(
    `INSERT INTO stamps (subject_id, season, event_id, granted_at, presence_source, grant_kind, issued_at) VALUES ($1, $2, $3, $4, 'tv', 'presence', $4) ON CONFLICT DO NOTHING`,
    [subject, SEASON, eventId, m + 15_000],
  );
type Body = { ok: boolean; value?: unknown; error?: { code: string; reason?: string } };
async function vote(w: Who, eventId: string, stars: unknown): Promise<{ status: number; body: Body }> {
  const res = await h.call(`/api/me/rating-votes/${eventId}`, { method: 'PUT', body: { stars }, jar: w.jar, ip: w.ip });
  return { status: res.status, body: (await res.json()) as Body };
}
const mineOf = async (w: Who) => ((await (await h.call('/api/me/rating-votes', { method: 'GET', jar: w.jar, ip: w.ip })).json()) as Body).value;
interface Board { rows: { eventId: string; mean: number; votes: number; score: number; place: number }[]; totalVotes: number; closeAt: number; closed: boolean }
async function board(): Promise<{ b: Board; res: Response }> {
  const res = await h.call('/api/rating', { method: 'GET' });
  expect(res.status).toBe(200);
  return { b: ((await res.json()) as { ok: boolean; value: Board }).value, res };
}
const votesOf = async (subject: string) => (await pool.query('SELECT event_id, stars, voted_at FROM rating_votes WHERE subject = $1 AND season = $2 ORDER BY event_id', [subject, SEASON])).rows;

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 3 });
  h = await buildAuthHarness(redis as never, (deps) => {
    deps.catalogStore = { read: async () => stored };
    deps.live = { ...deps.live!, events: { events: async () => live } };
    const capture = (fields: Record<string, unknown>) => void logs.push(fields);
    deps.log = { info: capture, warn: capture, error: capture };
  });
  presenceOf(h.deps).clear();
  await setClock(M + 16_000);
}, 60_000);

afterAll(async () => {
  await h.call('/api/_test/clock', { body: { at: Date.now(), speed: 1, frozen: false } });
  await pool.query('DELETE FROM rating_votes WHERE season = $1', [SEASON]);
  await pool.query('DELETE FROM rating_state WHERE season = $1', [SEASON]);
  await pool.query('DELETE FROM stamps WHERE season = $1', [SEASON]);
  await pool.query('DELETE FROM auth_link_retries WHERE user_id = ANY($1::text[]) OR from_subject = ANY($1::text[])', [made]);
  await pool.query('DELETE FROM users WHERE created_at >= $1', [started]);
  await pool.end();
  await redis.deleteByPrefix('auth:');
  await redis.close();
});

describe('vote (AC-41 ... AC-46)', () => {
  it('AC-41: one vote per subject and event, a repeat replaces; `mine` shows it; the metric counts results (NFR-11)', async () => {
    const w = await guest();
    await stamp(w.subject, R1);
    const first = await vote(w, R1, 5);
    expect(first).toMatchObject({ status: 200, body: { ok: true, value: { eventId: R1, stars: 5 } } });
    expect((await vote(w, R1, 3)).status).toBe(200);
    const rows = await votesOf(w.subject);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ event_id: R1, stars: 3 });
    expect(await mineOf(w)).toEqual({ [R1]: 3 });
    expect(logs.filter((l) => l.metric === 'rating.votes' && l.result === 'ok').length).toBeGreaterThanOrEqual(2);
  });

  it('AC-41: a subject cannot read or write another subject\'s votes (the subject is the session\'s)', async () => {
    const a = await guest();
    const b = await guest();
    await stamp(a.subject, R1);
    expect((await vote(a, R1, 4)).status).toBe(200);
    expect(await mineOf(b)).toEqual({});
  });

  it('AC-42: no stamp -> forbidden/no-stamp, nothing stored', async () => {
    const w = await guest();
    const r = await vote(w, R1, 4);
    expect(r).toMatchObject({ status: 403, body: { ok: false, error: { code: 'forbidden', reason: 'no-stamp' } } });
    expect(await votesOf(w.subject)).toHaveLength(0);
  });

  it('AC-45: not a main celebration / countdown-only -> forbidden/not-rated', async () => {
    const w = await guest();
    await stamp(w.subject, NR);
    await stamp(w.subject, CD);
    for (const id of [NR, CD]) expect(await vote(w, id, 4)).toMatchObject({ status: 403, body: { error: { code: 'forbidden', reason: 'not-rated' } } });
  });

  it('AC-46: stars not an integer 1..5 -> 400 validation; unknown event -> 404 not_found', async () => {
    const w = await guest();
    await stamp(w.subject, R1);
    for (const stars of [0, 6, 2.5, '3', null, -1]) expect((await vote(w, R1, stars)).status, String(stars)).toBe(400);
    const extra = await h.call(`/api/me/rating-votes/${R1}`, { method: 'PUT', body: { stars: 3, extra: 1 }, jar: w.jar, ip: w.ip });
    expect(extra.status).toBe(400);
    expect(await vote(w, `nope-${run}`, 4)).toMatchObject({ status: 404, body: { error: { code: 'not_found' } } });
    expect(await votesOf(w.subject)).toHaveLength(0);
  });

  it('AC-43: open from m + 15 s - Δ (one ms earlier -> conflict/not-open); AC-44: open to closeAt + Δ - 1, closed from closeAt + Δ', async () => {
    const w = await guest();
    await stamp(w.subject, R2, M2);
    await setClock(M2 + 15_000 - DELTA - 1);
    expect(await vote(w, R2, 4)).toMatchObject({ status: 409, body: { error: { code: 'conflict', reason: 'not-open' } } });
    await setClock(M2 + 15_000 - DELTA);
    expect((await vote(w, R2, 4)).status).toBe(200);
    await setClock(CLOSE + DELTA - 1);
    expect((await vote(w, R2, 5)).status).toBe(200);
    await setClock(CLOSE + DELTA);
    expect(await vote(w, R2, 1)).toMatchObject({ status: 409, body: { error: { code: 'conflict', reason: 'closed' } } });
    expect((await votesOf(w.subject))[0]).toMatchObject({ stars: 5 });
    const { b } = await board();
    expect(b.closed).toBe(true);
    await setClock(M2 + 60_000);
  });

  it('the vote route needs a body within 4 KiB and answers private, no-store', async () => {
    const w = await guest();
    await stamp(w.subject, R1);
    const big = await h.call(`/api/me/rating-votes/${R1}`, { method: 'PUT', body: { stars: 3, pad: 'a'.repeat(5_000) }, jar: w.jar, ip: w.ip });
    expect([400, 413]).toContain(big.status);
    const ok = await h.call(`/api/me/rating-votes/${R1}`, { method: 'PUT', body: { stars: 3 }, jar: w.jar, ip: w.ip });
    expect(ok.headers.get('cache-control')).toBe('private, no-store');
  });
});

describe('board (AC-47)', () => {
  it('public, cached 15 s, no cookie; weighted places by the shared rule; zero-vote events last; `mine` is anonymous-safe', async () => {
    await pool.query('DELETE FROM rating_votes WHERE season = $1', [SEASON]);
    await setClock(M2 + 60_000);
    const stars: [string, number][] = [[R1, 5], [R1, 5], [R1, 3], [R2, 2]];
    for (const [eventId, s] of stars) {
      const w = await guest();
      await stamp(w.subject, eventId, eventId === R1 ? M : M2);
      expect((await vote(w, eventId, s)).status).toBe(200);
    }
    const { b, res } = await board();
    expect(res.headers.get('cache-control')).toBe('public, s-maxage=15');
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(b.totalVotes).toBe(4);
    expect(b.closed).toBe(false);
    expect(b.closeAt).toBe(CLOSE);
    expect(b.rows.map((r) => r.eventId)).toEqual([R1, R2, R3]);
    expect(b.rows.map((r) => r.place)).toEqual([1, 2, 3]);
    const mean = (13 / 3 + 2) / 2;
    expect(b.rows[0]).toMatchObject({ votes: 3 });
    expect(b.rows[0]!.mean).toBeCloseTo(13 / 3, 9);
    expect(b.rows[0]!.score).toBeCloseTo(weightedScore(13 / 3, 3, mean, 1), 9);
    expect(b.rows[2]).toMatchObject({ votes: 0, mean: 0 });
    expect(b.rows.some((r) => r.eventId === NR || r.eventId === CD)).toBe(false);
    expect(JSON.stringify(b)).not.toMatch(/subject|mine/);
    const anon = await h.call('/api/me/rating-votes', { method: 'GET', ip: freshIp() });
    expect(await anon.json()).toEqual({ ok: true, value: {} });
  });
});

describe('merge and subject data (AC-50)', () => {
  it('the registry has the row `rating`; a sign-in of a guest keeps the later vote per event, moves the rest, empties the guest; a repeat changes nothing', { timeout: 60_000 }, async () => {
    expect(authLinkRegistry.map((r) => r.key)).toContain('rating');
    const addr = emailOf('rmerge');
    const accJar = new CookieJar();
    const account = await signedIn(h, redis, accJar, addr, made);
    const g = await guest();
    await stamp(g.subject, R1);
    await stamp(g.subject, R2, M2);
    await stamp(account, R1);
    await setClock(M2 + 100_000);
    expect((await vote({ jar: accJar, ip: freshIp(), subject: account }, R1, 2)).status).toBe(200);
    await setClock(M2 + 200_000);
    expect((await vote(g, R1, 5)).status).toBe(200); // later than the account's
    expect((await vote(g, R2, 4)).status).toBe(200);
    await pool.query('DELETE FROM rating_state WHERE season = $1', [SEASON]);

    await signedIn(h, redis, g.jar, addr, made); // the real sign-in runs the registry
    expect(await votesOf(g.subject)).toHaveLength(0);
    expect((await votesOf(account)).map((r) => [r.event_id, Number(r.stars)])).toEqual([[R1, 5], [R2, 4]]);
    expect((await pool.query('SELECT dirty_since FROM rating_state WHERE season = $1', [SEASON])).rows[0]?.dirty_since).not.toBeNull();

    const link = authLinkRegistry.find((r) => r.key === 'rating')!;
    await link.link({ fromSubject: g.subject, toSubject: account, deps: h.deps });
    await link.link({ fromSubject: g.subject, toSubject: account, deps: h.deps });
    expect((await votesOf(account)).map((r) => Number(r.stars))).toEqual([5, 4]);
  });

  it('an earlier guest vote does not replace the account\'s later one', async () => {
    const a = await guest();
    const g = await guest();
    await stamp(a.subject, R1);
    await stamp(g.subject, R1);
    await setClock(M2 + 300_000);
    expect((await vote(g, R1, 1)).status).toBe(200);
    await setClock(M2 + 400_000);
    expect((await vote(a, R1, 4)).status).toBe(200);
    await ratingOf(h.deps).store.mergeInto(g.subject, a.subject, M2 + 500_000);
    expect((await votesOf(a.subject)).map((r) => Number(r.stars))).toEqual([4]);
    expect(await votesOf(g.subject)).toHaveLength(0);
  });

  it('export lists the votes; erase removes them and the next board is without them', async () => {
    const w = await guest();
    await stamp(w.subject, R3, M2);
    await setClock(M2 + 600_000);
    expect((await vote(w, R3, 5)).status).toBe(200);
    const before = (await board()).b.rows.find((r) => r.eventId === R3)!;
    expect(before.votes).toBe(1);
    const exported = await runSubjectDataInScope(h.deps, 'export', w.subject, subjectDataRegistry);
    expect(exported.ok).toBe(true);
    const data = (exported as { results: Record<string, { votes: { eventId: string; stars: number }[] }> }).results.rating!;
    expect(data.votes).toMatchObject([{ eventId: R3, stars: 5 }]);
    await pool.query('UPDATE rating_state SET dirty_since = NULL WHERE season = $1', [SEASON]);
    const erased = await runSubjectDataInScope(h.deps, 'erase', w.subject, subjectDataRegistry);
    expect(erased.ok).toBe(true);
    expect(await votesOf(w.subject)).toHaveLength(0);
    expect((await pool.query('SELECT dirty_since FROM rating_state WHERE season = $1', [SEASON])).rows[0]?.dirty_since).not.toBeNull();
    expect((await board()).b.rows.find((r) => r.eventId === R3)!.votes).toBe(0);
  });
});

describe('per-client vote cap (S19-21)', () => {
  it('10 distinct guests of one client vote for one event; the 11th -> rate_limited; an admitted one re-votes; another event and client pass', { timeout: 60_000 }, async () => {
    await setClock(M2 + 700_000);
    const ip = freshIp();
    const voters: Who[] = [];
    for (let i = 0; i < 11; i += 1) {
      const w = await guest(ip);
      await stamp(w.subject, R2, M2);
      await stamp(w.subject, R1);
      voters.push(w);
    }
    for (const w of voters.slice(0, 10)) expect((await vote(w, R2, 4)).status).toBe(200);
    const refused = await vote(voters[10]!, R2, 5);
    expect(refused.status).toBe(429);
    expect(refused.body.error).toMatchObject({ code: 'rate_limited' });
    expect(await votesOf(voters[10]!.subject)).toEqual([]);
    expect((await vote(voters[0]!, R2, 2)).status).toBe(200);
    expect((await vote(voters[10]!, R1, 5)).status).toBe(200);
    const other = await guest();
    await stamp(other.subject, R2, M2);
    expect((await vote(other, R2, 3)).status).toBe(200);
    expect(logs.some((l) => l.metric === 'rating.votes' && l.result === 'rate-limited')).toBe(true);
  });
});

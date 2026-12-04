/**
 * SPEC-19 W46 - the rating snapshot runner over this slot's Postgres (`rating_state`, `rating_votes`) and Redis
 * (lease), on a substitute server clock stepped like the 5 s ticker:
 * AC-48 (votes every second for 3 min -> 3..6 snapshots, gaps 30..60 s; no votes -> none; a failed publication is
 * retried; two nodes ticking at once publish once), AC-49 / EC-14 (3 leader changes in 40 min -> 1 message; after
 * 61 min -> the second, carrying the leader of its moment; votes stopped inside the hour -> one re-check after it),
 * the `rating-tick` door through the real pipeline, and (with Centrifugo up) the envelope on `rating:<prefix>state`
 * accepted by the site's guard `isRatingEvent`.
 */
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { isRatingEvent, type RatingBoard, type Stars } from '@time2fest/contracts';
import { chatSystemSchema } from '@time2fest/contracts/schemas';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rightsDbOfPool } from '../../src/auth/pool';
import type { StoredCatalog } from '../../src/catalog/ports';
import type { RatingCatalogView } from '../../src/rating/ports';
import { createMemoryStore } from '../../src/adapters/redis';
import { realClock } from '../../src/clock';
import type { FastStore } from '../../src/ports';
import { createRatingRunner, leaderMessageId, RATING_LEADER_EVERY_MS, RATING_PUBLISH_EVERY_MS, RATING_TICK_MS, RATING_VERIFY_AFTER_MS, type RatingRunnerDeps } from '../../src/rating/runner';
import { boardOf } from '../../src/rating/service';
import { createRatingStateStore, createRatingStore } from '../../src/rating/store';
import { buildAuthHarness, type AuthHarness } from '../support/authClient';
import { ownRedis } from './helpers';
import { api, describeRealtime, name } from './realtime-support';

const redis = ownRedis();
const run = randomBytes(3).toString('hex');
const T0 = Date.parse('2027-01-01T00:10:00Z');
const MIN = 60_000;
const ev = (n: string) => `${n}-${run}`;
const EVENTS = ['a', 'b', 'c', 'd'].map(ev);

let pool: pg.Pool;
const seasons: string[] = [];
const quiet = { info: () => {}, warn: () => {} };

function viewOf(season: string): RatingCatalogView {
  return { season, closeAt: T0 + 24 * 60 * MIN, events: new Map(EVENTS.map((id) => [id, { midnightMs: T0 - MIN, rateable: true }])) };
}

/** A runner over the real tables with a recording publisher; `fail` makes the next publications fail. */
function harness(season: string, holder = 'n1', fast: FastStore = redis) {
  const db = rightsDbOfPool(pool);
  const store = createRatingStore(async () => db);
  const pubs: { at: number; rows: number; totalVotes: number; envelope: unknown }[] = [];
  const leaders: { at: number; payload: Record<string, unknown>; id: string }[] = [];
  const state = { fail: false, now: 0, during: undefined as (() => Promise<void>) | undefined };
  const deps: RatingRunnerDeps = {
    state: createRatingStateStore(async () => db),
    fast: () => fast,
    holderId: holder,
    catalog: async () => ({ season, leaderInfo: (id) => ({ city: `City ${id}`, flagCode: 'aa' }) }),
    board: async () => boardOf(viewOf(season), await store.totals(season), state.now),
    publish: async (envelope) => {
      if (state.fail) return false;
      if (state.during !== undefined) await state.during();
      pubs.push({ at: state.now, rows: envelope.data.rows.length, totalVotes: envelope.data.totalVotes, envelope });
      return true;
    },
    publishSystem: async (input) => {
      leaders.push({ at: input.createdAt, payload: input.payload, id: input.id });
      return { created: true };
    },
    log: quiet,
  };
  const runner = createRatingRunner(deps);
  const tick = (at: number) => ((state.now = at), runner.tick(at));
  const vote = (subject: string, eventId: string, stars: Stars, at: number) => store.upsertVote(subject, season, eventId, stars, at);
  return { runner, tick, vote, pubs, leaders, state, deps, store };
}

const newSeason = () => {
  const s = `t19s-${run}-${seasons.length}`;
  seasons.push(s);
  return s;
};
/** Makes `eventId` the leader: `n` five-star votes by fresh subjects. */
async function lead(h: ReturnType<typeof harness>, eventId: string, n: number, at: number) {
  for (let i = 0; i < n; i++) await h.vote(`s-${eventId}-${at}-${i}`, eventId, 5, at);
}

beforeAll(() => {
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 4 });
});

afterAll(async () => {
  await pool.query('DELETE FROM rating_votes WHERE season = ANY($1::text[])', [seasons]);
  await pool.query('DELETE FROM rating_state WHERE season = ANY($1::text[])', [seasons]);
  await pool.end();
  await redis.close();
});

describe('snapshot cadence (AC-48)', () => {
  it('votes every second for 3 min -> 3..6 snapshots with gaps 30..60 s; the last carries every vote', { timeout: 120_000 }, async () => {
    const h = harness(newSeason());
    let total = 0;
    for (let s = 0; s <= 180; s++) {
      const at = T0 + s * 1_000;
      if (s < 180) {
        await h.vote(`v-${s}`, EVENTS[s % EVENTS.length]!, (1 + (s % 5)) as Stars, at);
        total += 1;
      }
      if ((s * 1_000) % RATING_TICK_MS === 0) await h.tick(at);
    }
    // Votes stop: ticks keep running for 2 more minutes and publish only the outstanding change.
    for (let s = 185; s <= 300; s += 5) await h.tick(T0 + s * 1_000);
    const n = h.pubs.length;
    console.log(`[AC-48] snapshots ${n}, at s ${h.pubs.map((p) => (p.at - T0) / 1_000).join(',')}`);
    expect(n).toBeGreaterThanOrEqual(3);
    expect(n).toBeLessThanOrEqual(6);
    for (let i = 1; i < n; i++) {
      const gap = h.pubs[i]!.at - h.pubs[i - 1]!.at;
      expect(gap).toBeGreaterThanOrEqual(30_000);
      expect(gap).toBeLessThanOrEqual(60_000);
    }
    expect(h.pubs.at(-1)!.totalVotes).toBe(total);
    expect(h.pubs[0]!.rows).toBe(EVENTS.length);
    for (const p of h.pubs) expect(isRatingEvent(p.envelope)).toBe(true);
    const st = (await pool.query('SELECT dirty_since FROM rating_state WHERE season = $1', [seasons.at(-1)])).rows[0];
    expect(st.dirty_since).toBeNull();
  });

  it('no votes -> no snapshot', async () => {
    const h = harness(newSeason());
    for (let s = 0; s <= 180; s += 5) expect((await h.tick(T0 + s * 1_000)).published).toBe(false);
    expect(h.pubs).toHaveLength(0);
  });

  it('a failed publication keeps the change: the next due tick publishes it', async () => {
    const h = harness(newSeason());
    await h.vote('f1', EVENTS[0]!, 4, T0);
    h.state.fail = true;
    expect((await h.tick(T0)).result).toBe('failed');
    h.state.fail = false;
    expect((await h.tick(T0 + RATING_TICK_MS)).published).toBe(true);
    expect(h.pubs).toHaveLength(1);
    expect(h.pubs[0]!.totalVotes).toBe(1);
  });

  it('two nodes ticking at the same moment publish the change once', async () => {
    const season = newSeason();
    const a = harness(season, 'n1');
    const b = harness(season, 'n2');
    await a.vote('t1', EVENTS[0]!, 5, T0);
    const res = await Promise.all([a.tick(T0), b.tick(T0)]);
    expect(a.pubs.length + b.pubs.length).toBe(1);
    expect(res.map((r) => r.result).sort()).toEqual(expect.arrayContaining(['published']));
    // A second pass at the same moment (lease free again) finds nothing due.
    expect((await b.tick(T0 + 1)).published).toBe(false);
  });
});

describe('review fixes B (A19-20, A19-21, S19-24)', () => {
  it('a vote during a publication sets the flag again: the next due tick publishes it', async () => {
    const h = harness(newSeason());
    await h.vote('d1', EVENTS[0]!, 4, T0);
    h.state.during = async () => {
      h.state.during = undefined;
      await h.vote('d2', EVENTS[1]!, 5, T0 + 1);
    };
    expect((await h.tick(T0)).published).toBe(true);
    expect(h.pubs[0]!.totalVotes).toBe(1);
    const st = (await pool.query('SELECT dirty_since FROM rating_state WHERE season = $1', [seasons.at(-1)])).rows[0];
    expect(st.dirty_since).not.toBeNull();
    expect((await h.tick(T0 + RATING_PUBLISH_EVERY_MS)).published).toBe(true);
    expect(h.pubs[1]!.totalVotes).toBe(2);
  });

  it('a vote whose flag write lost the race with the claim is caught by the check after the publication', async () => {
    const season = newSeason();
    const h = harness(season);
    await h.vote('r1', EVENTS[0]!, 4, T0);
    // The race: the vote row commits after the board read, its statement saw the flag still set (no flag written).
    h.state.during = async () => {
      h.state.during = undefined;
      await pool.query('INSERT INTO rating_votes (subject, season, event_id, stars, voted_at) VALUES ($1, $2, $3, 5, $4)', ['r2', season, EVENTS[1], T0 + 1]);
    };
    expect((await h.tick(T0)).published).toBe(true);
    expect((await pool.query('SELECT dirty_since FROM rating_state WHERE season = $1', [season])).rows[0].dirty_since).toBeNull();
    await h.tick(T0 + RATING_VERIFY_AFTER_MS);
    expect((await pool.query('SELECT dirty_since FROM rating_state WHERE season = $1', [season])).rows[0].dirty_since).not.toBeNull();
    expect((await h.tick(T0 + RATING_PUBLISH_EVERY_MS)).published).toBe(true);
    expect(h.pubs.at(-1)!.totalVotes).toBe(2);
    // Nothing changed since: the next check sets nothing, no more snapshots.
    for (let s = 50; s <= 150; s += 5) await h.tick(T0 + s * 1_000);
    expect(h.pubs).toHaveLength(2);
  });

  it('the lease is released only by its holder (a tick slower than the TTL keeps the lease of the next holder)', async () => {
    const h = harness(newSeason(), 'slow-node');
    await h.vote('l1', EVENTS[0]!, 3, T0);
    h.state.during = async () => {
      h.state.during = undefined;
      // The slow node's lease expired and another node took it.
      await redis.del('rating:lease:snapshot');
      expect(await redis.setIfAbsent('rating:lease:snapshot', 'other-node', 60_000)).toBe(true);
    };
    expect((await h.tick(T0)).published).toBe(true);
    expect(await redis.get('rating:lease:snapshot')).toBe('other-node');
    await redis.del('rating:lease:snapshot');
  });

  it('two runners whose leases do not exclude each other post one leader message; the id is deterministic', async () => {
    const season = newSeason();
    const [A, B] = EVENTS as [string, string];
    const first = harness(season, 'n1');
    await lead(first, A, 1, T0);
    await first.tick(T0);
    await lead(first, B, 3, T0 + 5 * MIN);
    await first.tick(T0 + 5 * MIN);
    expect(first.leaders).toHaveLength(1);
    // After the hour both nodes re-check at once, each with its own lease store (the lease gives no exclusion).
    const a = harness(season, 'a', createMemoryStore(realClock));
    const b = harness(season, 'b', createMemoryStore(realClock));
    const at = T0 + 61 * MIN;
    await Promise.all([a.tick(at), b.tick(at)]);
    expect(a.leaders.length + b.leaders.length).toBe(1);
    const posted = [...a.leaders, ...b.leaders][0]!;
    expect(posted.payload).toMatchObject({ eventId: B });
    expect(posted.id).toBe(leaderMessageId(season, B, at));
    expect(leaderMessageId(season, B, at + 1_000)).toBe(posted.id);
    // The SQL claim alone: of two concurrent claims one wins.
    const st = createRatingStateStore(async () => rightsDbOfPool(pool));
    const both = await Promise.all([st.claimLeader(season, A, at + 2 * RATING_LEADER_EVERY_MS, RATING_LEADER_EVERY_MS), st.claimLeader(season, A, at + 2 * RATING_LEADER_EVERY_MS, RATING_LEADER_EVERY_MS)]);
    expect(both.filter(Boolean)).toHaveLength(1);
  });
});

describe('leader message (AC-49, EC-14)', () => {
  it('3 leader changes in 40 min -> 1 message; after 61 min -> the second, with the leader of that moment', { timeout: 60_000 }, async () => {
    const h = harness(newSeason());
    const [A, B, C, D] = EVENTS as [string, string, string, string];
    await lead(h, A, 1, T0);
    await h.tick(T0);
    expect(h.leaders).toHaveLength(1);
    expect(h.leaders[0]!.payload).toMatchObject({ eventId: A, city: `City ${A}`, flagCode: 'aa' });
    expect(() => chatSystemSchema.parse({ ...h.leaders[0]!.payload, kind: 'rating-leader' })).not.toThrow();
    // Three changes inside 40 minutes: snapshots go out, no message.
    let n = 1;
    for (const [i, leader] of [B, C, D].entries()) {
      const at = T0 + (i + 1) * 10 * MIN;
      n += 1;
      await lead(h, leader, n, at);
      await h.tick(at);
    }
    expect(h.pubs.length).toBeGreaterThanOrEqual(4);
    expect(h.leaders).toHaveLength(1);
    // Votes go on: at 61 min the next snapshot carries the second message with the current leader (D).
    await h.vote('late', A, 1, T0 + 61 * MIN);
    await h.tick(T0 + 61 * MIN);
    expect(h.leaders).toHaveLength(2);
    expect(h.leaders[1]!.payload).toMatchObject({ eventId: D });
    expect(h.leaders[1]!.id.length).toBeLessThanOrEqual(64);
    expect(h.leaders[1]!.id).not.toBe(h.leaders[0]!.id);
  });

  it('votes stopped inside the hour -> one re-check after the hour announces the leader; no repeat', async () => {
    const h = harness(newSeason());
    const [A, B] = EVENTS as [string, string];
    await lead(h, A, 1, T0);
    await h.tick(T0);
    await lead(h, B, 3, T0 + 5 * MIN);
    await h.tick(T0 + 5 * MIN);
    expect(h.leaders).toHaveLength(1);
    for (let m = 6; m <= 59; m += 1) await h.tick(T0 + m * MIN);
    expect(h.leaders).toHaveLength(1);
    await h.tick(T0 + 60 * MIN);
    expect(h.leaders).toHaveLength(2);
    expect(h.leaders[1]!.payload).toMatchObject({ eventId: B });
    for (let m = 61; m <= 130; m += 1) await h.tick(T0 + m * MIN);
    expect(h.leaders).toHaveLength(2);
  });

  it('the same leader after an hour -> no new message', async () => {
    const h = harness(newSeason());
    const [A] = EVENTS as [string];
    await lead(h, A, 2, T0);
    await h.tick(T0);
    await h.vote('more', A, 5, T0 + 70 * MIN);
    await h.tick(T0 + 70 * MIN);
    expect(h.leaders).toHaveLength(1);
  });
});

describe('door and channel', () => {
  let ah: AuthHarness;
  const season = newSeason();
  const stored: StoredCatalog = {
    season: { id: '1', key: season, generatedAt: '2026-11-01T00:00:00Z', tzdbVersion: '2026f' },
    zones: [{ zoneId: 'za', midnightUtc: new Date(T0 - MIN).toISOString() }],
    countries: [{ iso: 'AA', flagCode: 'aa' }],
    cities: [{ cityId: 'c1', countryIso: 'AA', zoneId: 'za', name: { uk: 'Місто' } }],
    events: EVENTS.map((eventId) => ({ eventId, countryIso: 'AA', cityId: 'c1', zoneId: 'za', midnightUtc: new Date(T0 - MIN).toISOString(), slot: 'midnight', isMainCelebration: true, type: 'show' })),
    traditions: [],
  };
  const live = stored.events.map((e) => ({ eventId: e.eventId as string, zoneId: 'za', moment: T0 - MIN, nonMidnight: false, hidden: false }));

  beforeAll(async () => {
    ah = await buildAuthHarness(redis as never, (deps) => {
      deps.catalogStore = { read: async () => stored };
      deps.live = { ...deps.live!, events: { events: async () => live } };
    });
  }, 60_000);
  afterAll(async () => {
    await pool.query("DELETE FROM chat_messages WHERE id LIKE $1", [`rl:${season}:%`]).catch(() => undefined);
  });

  const tickDoor = async (at: number) => {
    const res = await ah.call('/api/_test/rating-tick', { body: { now: new Date(at).toISOString() } });
    expect(res.status).toBe(200);
    return ((await res.json()) as { value: { result: string; published: boolean; leader?: string } }).value;
  };

  it('`rating-tick`: one tick at a substitute now; a vote -> published with the leader; nothing new -> idle', async () => {
    const store = createRatingStore(async () => rightsDbOfPool(pool));
    await store.upsertVote('door-1', season, EVENTS[1]!, 5, T0);
    expect(await tickDoor(T0)).toMatchObject({ result: 'published', published: true, leader: EVENTS[1] });
    expect(await tickDoor(T0 + RATING_TICK_MS)).toMatchObject({ result: 'idle', published: false });
    const bad = await ah.call('/api/_test/rating-tick', { body: { now: 'yesterday' } });
    expect(bad.status).toBe(400);
  });

  describeRealtime('the snapshot on the public channel', () => {
    it('the envelope lands on `rating:<prefix>state` and passes the site guard', async () => {
      const store = createRatingStore(async () => rightsDbOfPool(pool));
      await store.upsertVote('door-2', season, EVENTS[2]!, 3, T0 + 2 * MIN);
      expect(await tickDoor(T0 + 2 * MIN)).toMatchObject({ published: true });
      const { status, json } = await api('history', { channel: name('rating'), limit: 1, reverse: true });
      expect(status).toBe(200);
      const pubs = (json.result as { publications?: { data: unknown }[] } | undefined)?.publications ?? [];
      expect(pubs).toHaveLength(1);
      const data = pubs[0]!.data as { type: string; data: RatingBoard };
      expect(isRatingEvent(data)).toBe(true);
      expect(data.data.totalVotes).toBe(2);
    });
  });
});

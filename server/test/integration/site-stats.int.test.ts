/**
 * «Статистика» (owner decision 2026-12-30) on the worktree's test database: the signed delivery of the edge, the job's snapshot over
 * real tables, and the owner-only page data with the switch. The three `site_stat*` tables belong to this file: emptied first.
 */
import { createHmac, randomUUID } from 'node:crypto';
import type { Payload } from 'payload';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rightsDbOf } from '../../src/auth/pool';
import { buildDispatcher, getDeps, payloadOf } from '../../src/container';
import type { Deps } from '../../src/endpoints/types';
import type { RightsDb } from '../../src/rights/ports';
import { createSiteStatsJob, kyivDayOf } from '../../src/stats/job';
import type { StatsAnswer } from '../../src/stats/schema';
import { BASE, silent, testDeps } from './helpers';
import { apiKeyHeader, makeAdmin, personMark, removeAdmins, rest, serviceMark, sessionCookie } from './payload-rest';

const SECRET = 'stats-edge-secret-for-tests-0123456789'; // check-secrets: allow test value
const PREVIOUS = 'stats-edge-secret-before-0123456789abc'; // check-secrets: allow test value
const OWNER = 'site-stats-owner@example.com';
const EDITOR = 'site-stats-agent@example.com';
const PASSWORD = 'site-stats-password-0001'; // check-secrets: allow test fake
const NOW = Date.now();
const MIN = Math.floor(NOW / 60_000);
const TODAY = kyivDayOf(NOW);
const YESTERDAY = kyivDayOf(NOW - 86_400_000);
const run = randomUUID().slice(0, 8);

describe('site statistics', { timeout: 60_000 }, () => {
  let deps: Deps;
  let payload: Payload;
  let db: RightsDb;
  let owner: Record<string, string>;
  let agent: Record<string, string>;
  let send: (body: unknown, opts?: { secret?: string; sign?: string; raw?: string }) => Promise<Response>;
  const orders: string[] = [];

  const count = (now = NOW) =>
    createSiteStatsJob({
      lease: { acquire: async () => true, release: async () => {} },
      db: async () => db,
      online: async () => 12,
      mail: async () => ({ primary: { sent: 7, ceiling: 100 }, fallback: { sent: 1, ceiling: 1000 } }),
      host: async () => ({ cpu: 20, memory: 50, disk: 40 }),
      elapsed: () => performance.now(),
      log: silent,
    }).run(now);
  const page = async (): Promise<StatsAnswer> => ((await (await rest('GET', '/stats', { headers: owner })).json()) as { value: StatsAnswer }).value;
  const batch = (visits: number, people: number, over: Record<string, unknown> = {}) => ({
    v: 1,
    at: NOW,
    enabled: true,
    days: [
      { day: YESTERDAY, rows: [['*', 5, 4], ['PL', 5, 4]], steps: {} },
      { day: TODAY, rows: [['*', visits, people], ['UA', visits - 1, people - 1], ['US', 1, 1]], steps: { 'share-route': 3, 'share-pass': 2 } },
    ],
    minutes: [[MIN - 1, visits - 2], [MIN, 2]],
    ...over,
  });

  beforeAll(async () => {
    deps = testDeps({}, { T2F_EDGE_SECRET: SECRET, T2F_EDGE_SECRET_PREVIOUS: PREVIOUS });
    db = await rightsDbOf(deps);
    await db.query('DELETE FROM site_stat_days');
    await db.query('DELETE FROM site_stat_minutes');
    await db.query('UPDATE site_stats_state SET enabled = true, since_ms = NULL, last_ms = NULL, snapshot = NULL');
    const dispatch = await buildDispatcher(deps);
    send = (body, { secret = SECRET, sign, raw = JSON.stringify(body) } = {}) =>
      dispatch(
        new Request(`${BASE}/api/site-stats/ingest`, {
          method: 'POST',
          body: raw,
          headers: {
            'content-type': 'application/json',
            'x-t2f-edge': SECRET,
            'x-t2f-client': ';',
            'x-t2f-stats-sign': sign ?? createHmac('sha256', secret).update(`site-stats\n${raw}`).digest('hex'),
          },
        }),
      );
    payload = await payloadOf(getDeps())();
    await makeAdmin(payload, OWNER, PASSWORD, 'owner');
    owner = { cookie: await sessionCookie(payload, OWNER, PASSWORD), ...personMark() };
    const id = await makeAdmin(payload, EDITOR, PASSWORD, 'content-agent');
    const issued = (await (await rest('POST', `/admins/${id}/issue-key`, { headers: owner })).json()) as { key: string };
    agent = { ...apiKeyHeader(issued.key), ...serviceMark() };
  });
  afterAll(async () => {
    await db.query('DELETE FROM gifts WHERE order_id = ANY($1::uuid[])', [orders]);
    await db.query('DELETE FROM orders WHERE id = ANY($1::uuid[])', [orders]);
    await db.query('DELETE FROM chat_messages WHERE room = $1', [`stats-${run}`]);
    await db.query('UPDATE site_stats_state SET enabled = true');
    await removeAdmins(payload, [OWNER, EDITOR]);
    await deps.opsRunner?.stop();
  });

  it('refuses an unsigned, a wrongly signed, a malformed and an old body; stores nothing', async () => {
    expect((await send(batch(4, 3), { sign: '' })).status).toBe(403);
    expect((await send(batch(4, 3), { secret: 'x'.repeat(40) })).status).toBe(403);
    expect((await send(null, { raw: 'not json' })).status).toBe(400);
    expect((await send(batch(4, 3, { days: [{ day: TODAY, rows: [['<b>', 1, 1]], steps: {} }] }))).status).toBe(400);
    expect((await send(batch(4, 3, { at: NOW - 3_600_000 }))).status).toBe(400);
    expect((await db.query('SELECT 1 FROM site_stat_days')).rows).toHaveLength(0);
  });

  it('stores totals; a repeat and an older delivery change nothing; the previous secret still signs', async () => {
    const res = await send(batch(10, 6));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, value: { enabled: true } });
    expect(res.headers.get('set-cookie')).toBeNull();
    await send(batch(10, 6));
    await send(batch(8, 5), { secret: PREVIOUS });
    expect((await db.query(`SELECT n, people FROM site_stat_days WHERE metric = 'visits' AND country = '*' AND day = $1::date`, [TODAY])).rows).toEqual([{ n: 10, people: 6 }]);
  });

  it('the snapshot counts every source; gifts, returns and free passes apart', async () => {
    const before = await count().then(page);
    const base = before.snapshot!;
    const order = async (o: { status?: string; internal?: string | null; gift?: boolean }) => {
      const id = randomUUID();
      orders.push(id);
      const cols = (await db.query(`SELECT column_name AS c, data_type AS t FROM information_schema.columns WHERE table_name = 'orders' AND is_nullable = 'NO' AND column_default IS NULL`)).rows as { c: string; t: string }[];
      const known: Record<string, unknown> = { id, status: o.status ?? 'paid', internal: o.internal ?? null, price_cents: 700, currency: 'USD', product_key: 'pass', locale: 'en', paid_at: NOW, created_at: NOW, updated_at: NOW, consent_age18_at: NOW, consent_supply_at: NOW };
      for (const { c, t } of cols) known[c] ??= /int/.test(t) ? 1 : `${c}-${id}`;
      const keys = Object.keys(known);
      await db.query(`INSERT INTO orders (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(known));
      if (o.gift) await db.query(`INSERT INTO gifts (id, order_id, token, created_at, site_origin) VALUES ($1, $2, $3, $4, 'https://x.test')`, [randomUUID(), id, `tok-${id}`.padEnd(43, 'x').slice(0, 43), NOW]);
    };
    await order({});
    await order({ internal: 'erased' });
    await order({ gift: true });
    await order({ status: 'refunded' });
    await order({ internal: 'refundDue' });
    for (const [i, at] of [NOW, NOW - 5 * 60_000, NOW - 26 * 3_600_000].entries()) {
      await db.query(`INSERT INTO chat_messages (id, room, kind, created_at, nick, text, moderation, lang) VALUES ($1, $2, 'regular', $3, 'nick', 'private words', $4, 'en')`, [`st-${run}-${i}`, `stats-${run}`, at, i === 1 ? 'hidden' : 'ok']);
    }

    expect(await count(NOW)).toMatchObject({ result: 'counted', failed: [] });
    const { snapshot: s, enabled } = await page();
    expect(enabled).toBe(true);
    expect(s!.visits).toMatchObject({
      since: (MIN - 1) * 60_000,
      today: { visits: 10, people: 6 },
      yesterday: { visits: 5, people: 4 },
      total: { visits: 15, people: 10, days: 2 },
      countriesToday: [{ c: 'UA', visits: 9, people: 5 }, { c: 'US', visits: 1, people: 1 }],
    });
    expect(s!.visits!.countriesTotal.map((c) => c.c)).toEqual(['UA', 'PL', 'US']);
    const more = (a: { count: number }, b: { count: number }) => a.count - b.count;
    expect([more(s!.pass!.bought, base.pass!.bought), more(s!.pass!.gifted, base.pass!.gifted), more(s!.pass!.refunded, base.pass!.refunded)]).toEqual([2, 1, 2]);
    expect(s!.pass!.bought.cents - base.pass!.bought.cents).toBe(1400);
    expect(s!.shares).toMatchObject({ route: { total: 3, today: 3 }, passport: { total: 2, today: 2 }, other: { total: 0, today: 0 } });
    expect(s!.comments!.total - base.comments!.total).toBeGreaterThanOrEqual(2);
    expect(s!.comments!.hidden - base.comments!.hidden).toBe(1);
    expect(s!.charts.comments!.minute.n.at(-6)).toBeGreaterThanOrEqual(1);
    expect(s!.charts.visits!.minute.n.slice(-2)).toEqual([8, 2]);
    expect(s!.charts.online!.minute.n.at(-1)).toBe(12);
    expect(s!.online).toEqual({ people: 12 });
    expect(s!.mail).toMatchObject({ sent: 7, ceiling: 100, fallbackSent: 1, total: 8 });
    // Nothing about a person is in what the page gets.
    expect(JSON.stringify(s)).not.toMatch(/private words|nick|@|st-/);
  });

  it('comments erased after a month stay in the total', async () => {
    const { snapshot: a } = await page();
    await db.query('DELETE FROM chat_messages WHERE room = $1', [`stats-${run}`]);
    await count(NOW);
    expect((await page()).snapshot!.comments!.total).toBe(a!.comments!.total);
  });

  it('only the owner reads and switches; off: the edge is told and the job stops', async () => {
    expect((await rest('GET', '/stats', {})).status).toBe(403);
    expect((await rest('GET', '/stats', { headers: agent })).status).toBe(403);
    expect((await rest('POST', '/stats/toggle', { headers: agent, body: { enabled: false } })).status).toBe(403);
    expect((await rest('POST', '/stats/toggle', { headers: owner, body: { enabled: 'no' } })).status).toBe(400);
    expect((await rest('POST', '/stats/toggle', { headers: owner, body: { enabled: false } })).status).toBe(200);
    expect(await (await send(batch(10, 6))).json()).toMatchObject({ value: { enabled: false } });
    expect(await count(NOW + 60_000)).toEqual({ result: 'off' });
    expect((await page()).enabled).toBe(false);
    expect((await rest('POST', '/stats/toggle', { headers: owner, body: { enabled: true } })).status).toBe(200);
    expect(await (await send(batch(10, 6))).json()).toMatchObject({ value: { enabled: true } });
  });
});

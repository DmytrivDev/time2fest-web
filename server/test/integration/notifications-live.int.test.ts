/**
 * SPEC-19 W22 — the `live` reminder job (AC-35, AC-36, AC-38, AC-10, NFR-4) against the real Postgres and the seeded
 * catalog: the real `notif-live` row of the moments registry, called with the groups the scheduler would hand it
 * (server time = the group's `now`, test clock frozen by the doors), passes and profiles written by SQL.
 * - pass + two scheduled events → one item per event at T−15 (`live:<season>:<eventId>`, data params, country href);
 *   no pass → nothing; a repeated run → no duplicates; an unattached device pass of a guest counts;
 * - AC-36: the row's late rule stops at the event moment, and a run at/after midnight creates nothing;
 * - AC-38: a pass revoked before T−15 → nothing;
 * - S19-04: an unattached device pass counts for the guest of that device only, never for an account on it;
 * - AC-10: `live` off (or everything off) → nothing; turned on later → still nothing;
 * - W21 door `notif-create`: a cookie-less first call makes the guest and answers 200; a repeat is a duplicate; the
 *   settings gate applies to toggle kinds, not to `pay`; a key not of its kind is refused;
 * - NFR-4: 10 000 subjects with a pass and 10 scheduled events → every item within 60 s (T2F_MEASURE `notif-live-10k`).
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOWTO_BEFORE, type SeasonMoment } from '@time2fest/rules/time';
import { lateVerdict, untilBoundary } from '../../src/domain/scheduler/late';
import { firstOpenSeason } from '../../src/domain/rights/passSeason';
import { seasonCtxOf } from '../../src/endpoints/deps';
import { NOTIF_LIVE_ACTION } from '../../src/notifications/live';
import { momentActionsFor } from '../../src/registries/moments';
import type { MomentActionGroup, MomentActionRow } from '../../src/scheduler/ports';
import { printMeasure } from './measure';
import { bootHarness, captureLog, MIN, type Harness } from './scheduler-support';

interface Item {
  subject: string;
  key: string;
  kind: string;
  season: string;
  params: { eventId: string; flagCode: string; midnight: number };
  href: string;
  flag: string | null;
}

describe('notifications: live at T−15', { timeout: 300_000 }, () => {
  let h: Harness;
  let row: MomentActionRow;
  let moments: SeasonMoment[] = [];
  let a: SeasonMoment;
  let b: SeasonMoment;
  let season = '';

  const midnightOf = (m: SeasonMoment) => m.at + HOWTO_BEFORE;
  const group = (ms: readonly SeasonMoment[], now: number): MomentActionGroup => ({
    action: NOTIF_LIVE_ACTION,
    at: ms[0]?.at ?? now,
    moments: ms,
    consequenceId: `test:${randomUUID()}`,
    now,
    lateMs: Math.max(0, now - (ms[0]?.at ?? now)),
    runEpoch: 0,
  });
  const run = (ms: readonly SeasonMoment[], now: number) => row.run(group(ms, now), { cls: 'test', log: captureLog().log });

  const items = async (subject: string): Promise<Item[]> =>
    (await h.pool.query<Item>('SELECT subject, key, kind, season, params, href, flag FROM notifications WHERE subject = $1 ORDER BY key', [subject])).rows;

  async function subject(opts: { pass?: 'account' | 'device' | 'revoked' | 'none'; schedule: string[] }): Promise<string> {
    const id = randomUUID();
    const pass = opts.pass ?? 'account';
    if (pass === 'device') {
      const device = `dev-${randomUUID()}`;
      await h.pool.query(
        `INSERT INTO users (id, name, email, email_verified, is_anonymous, device_id, updated_at) VALUES ($1, '', $2, false, true, $3, now())`,
        [id, `guest-${id}@t2f.test`, device],
      );
      await h.pool.query(`INSERT INTO passes (season, source, grant_ref, device_id, issued_at) VALUES ($1, 'purchase', $2, $3, now())`, [season, `live-${id}`, device]);
    } else if (pass !== 'none') {
      await h.pool.query(
        `INSERT INTO passes (season, source, grant_ref, attached_user_id, issued_at, attached_at, revoked_at)
         VALUES ($1, 'purchase', $2, $3::uuid, now(), now(), ${pass === 'revoked' ? 'now()' : 'NULL'})`,
        [season, `live-${id}`, id],
      );
    }
    await h.pool.query(`INSERT INTO profiles (subject_id, schedule, updated_at) VALUES ($1, $2::text[], now())`, [id, opts.schedule]);
    return id;
  }
  const settings = (s: string, enabled: boolean, live: boolean) =>
    h.pool.query(
      `INSERT INTO notif_settings (subject, enabled, kinds, updated_at) VALUES ($1, $2, $3::jsonb, 0)
       ON CONFLICT (subject) DO UPDATE SET enabled = EXCLUDED.enabled, kinds = EXCLUDED.kinds`,
      [s, enabled, JSON.stringify({ live, stamp: true, reply: true, goal: true, streak: true })],
    );

  beforeAll(async () => {
    h = await bootHarness();
    const found = momentActionsFor('test').find((r) => r.key === NOTIF_LIVE_ACTION);
    if (!found) throw new Error('no notif-live row in the test class');
    row = found;
    moments = await h.moments();
    const reminders = moments.filter((m) => m.kind === 'event-reminder' && m.eventId && m.hidden !== true);
    expect(reminders.length).toBeGreaterThanOrEqual(10);
    [a, b] = [reminders[0] as SeasonMoment, reminders.find((m) => m.at !== reminders[0]?.at) as SeasonMoment];
    expect(b).toBeDefined();
    season = firstOpenSeason(a.at, seasonCtxOf(h.deps));
    await h.clock({ at: a.at, frozen: true });
  }, 120_000);

  afterAll(async () => {
    await h?.close();
  }, 120_000);

  it('AC-35: pass + two scheduled events → one item per event at T−15; no pass → none; a rerun adds nothing', async () => {
    const holder = await subject({ schedule: [String(a.eventId), String(b.eventId)] });
    const guest = await subject({ pass: 'device', schedule: [String(a.eventId)] });
    const free = await subject({ pass: 'none', schedule: [String(a.eventId), String(b.eventId)] });
    await run([a], a.at);
    await run([b], b.at + 1_000);
    const got = await items(holder);
    expect(got.map((i) => i.key)).toEqual([`live:${season}:${a.eventId}`, `live:${season}:${b.eventId}`].sort());
    const first = got.find((i) => i.key === `live:${season}:${a.eventId}`);
    expect(first).toMatchObject({ kind: 'live', season, params: { eventId: a.eventId, midnight: midnightOf(a) } });
    expect(first?.params.flagCode).toMatch(/^[A-Z]{2}/);
    expect(first?.flag).toBe(first?.params.flagCode);
    // SPEC-24 AC-20: the zone page of the event when its country has zone pages.
    expect(first?.href).toMatch(new RegExp(`^/country/[a-z0-9-]+/(?:[a-z0-9-]+/)?\\?e=${encodeURIComponent(String(a.eventId))}$`));
    expect((await items(guest)).map((i) => i.key)).toEqual([`live:${season}:${a.eventId}`]);
    expect(await items(free)).toEqual([]);
    await run([a], a.at + 2_000);
    await run([a, b], b.at + 3_000);
    expect(await items(holder)).toHaveLength(2);
  });

  it('AC-36: the row stops at the event moment; a run after midnight creates nothing', async () => {
    expect(row.late).toEqual({ until: 'event-moment' });
    const byKey = new Map(moments.map((m) => [m.key, m]));
    const byKind = new Map<SeasonMoment['kind'], SeasonMoment[]>();
    for (const m of moments) byKind.set(m.kind, [...(byKind.get(m.kind) ?? []), m]);
    const bound = untilBoundary('event-moment', a.key, byKey, byKind);
    expect(bound).toBe(midnightOf(a));
    expect(lateVerdict(row.late, a.at, midnightOf(a) + 1, bound)).toMatchObject({ run: false, reason: 'until-passed' });
    const late = await subject({ schedule: [String(a.eventId)] });
    await run([a], midnightOf(a));
    await run([a], midnightOf(a) + 5 * MIN);
    expect(await items(late)).toEqual([]);
  });

  it('AC-38: a pass revoked before T−15 → no item', async () => {
    const revoked = await subject({ pass: 'revoked', schedule: [String(a.eventId)] });
    await run([a], a.at);
    expect(await items(revoked)).toEqual([]);
  });

  it('S19-04: an unattached device pass counts only for the guest of that device, not another account on it', async () => {
    const guest = await subject({ pass: 'device', schedule: [String(a.eventId)] });
    const { rows } = await h.pool.query<{ device_id: string }>('SELECT device_id FROM users WHERE id = $1::uuid', [guest]);
    const other = randomUUID();
    await h.pool.query(
      `INSERT INTO users (id, name, email, email_verified, is_anonymous, device_id, updated_at) VALUES ($1, '', $2, true, false, $3, now())`,
      [other, `acct-${other}@t2f.test`, rows[0]?.device_id],
    );
    await h.pool.query(`INSERT INTO profiles (subject_id, schedule, updated_at) VALUES ($1, $2::text[], now())`, [other, [String(a.eventId)]]);
    await run([a], a.at);
    expect((await items(guest)).map((i) => i.key)).toEqual([`live:${season}:${a.eventId}`]);
    expect(await items(other)).toEqual([]);
  });

  it('AC-10: live off or everything off → nothing; turned on later → still nothing', async () => {
    const off = await subject({ schedule: [String(a.eventId)] });
    const allOff = await subject({ schedule: [String(a.eventId)] });
    await settings(off, true, false);
    await settings(allOff, false, true);
    await run([a], a.at);
    expect(await items(off)).toEqual([]);
    expect(await items(allOff)).toEqual([]);
    await settings(off, true, true);
    await settings(allOff, true, true);
    // The scheduler never repeats a done moment; past midnight even a stray run is refused.
    await run([a], midnightOf(a) + 1);
    expect(await items(off)).toEqual([]);
    expect(await items(allOff)).toEqual([]);
  });

  it('W21: door notif-create works for a cookie-less caller, keeps keys unique and gates toggle kinds only', async () => {
    let cookie = '';
    const create = async (body: unknown) => {
      const origin = (process.env.T2F_ALLOWED_ORIGINS ?? '').split(',')[0]?.trim() || 'http://127.0.0.1:3000';
      const headers: Record<string, string> = { 'content-type': 'application/json', origin };
      if (cookie) headers.cookie = cookie;
      const res = await h.dispatch(new Request('http://127.0.0.1:3000/api/_test/notif-create', { method: 'POST', body: JSON.stringify(body), headers }));
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(/,(?=\s*[^;=]+=)/).map((c) => c.split(';')[0]?.trim()).join('; ');
      return { status: res.status, json: (await res.json()) as { ok: boolean; value?: { created: boolean; reason?: string } } };
    };
    const streak = { kind: 'streak', key: 'streak:2027:3', params: { count: 3 }, href: '/passport/' };
    const first = await create(streak);
    expect(first).toMatchObject({ status: 200, json: { ok: true, value: { created: true } } });
    expect(cookie).not.toBe('');
    expect((await create(streak)).json.value).toEqual({ created: false, reason: 'duplicate' });
    const owner = (await h.pool.query<{ subject: string }>(`SELECT subject FROM notifications WHERE key = 'streak:2027:3'`)).rows;
    expect(owner).toHaveLength(1);
    await settings(String(owner[0]?.subject), false, true);
    expect((await create({ ...streak, key: 'streak:2027:4', params: { count: 4 } })).json.value).toEqual({ created: false, reason: 'suppressed' });
    expect((await create({ kind: 'pay', key: 'pay:2027:o1:paid', params: { change: 'paid', orderId: 'o1' } })).json.value).toEqual({ created: true });
    expect((await create({ ...streak, key: 'goal:2027:3' })).status).toBe(400);
  });

  it('NFR-4: 10 000 subjects with a pass and 10 scheduled events → every item within 60 s', async () => {
    const ten = [...new Set(moments.filter((m) => m.kind === 'event-reminder' && m.eventId && m.hidden !== true).map((m) => String(m.eventId)))].slice(0, 10);
    expect(ten).toContain(String(a.eventId));
    await h.pool.query(
      `WITH s AS (SELECT gen_random_uuid() AS id FROM generate_series(1, 10000)),
            p AS (INSERT INTO passes (season, source, grant_ref, attached_user_id, issued_at, attached_at)
                  SELECT $1, 'purchase', 'load-' || id::text, id, now(), now() FROM s RETURNING attached_user_id)
       INSERT INTO profiles (subject_id, schedule, updated_at) SELECT attached_user_id::text, $2::text[], now() FROM p`,
      [season, ten],
    );
    const before = Number((await h.pool.query<{ n: string }>(`SELECT count(*)::text AS n FROM notifications n JOIN passes x ON x.attached_user_id::text = n.subject WHERE n.key = $1 AND x.grant_ref LIKE 'load-%'`, [`live:${season}:${a.eventId}`])).rows[0]?.n);
    const t = performance.now();
    await run([a], a.at);
    const ms = performance.now() - t;
    const after = Number((await h.pool.query<{ n: string }>(`SELECT count(*)::text AS n FROM notifications n JOIN passes x ON x.attached_user_id::text = n.subject WHERE n.key = $1 AND x.grant_ref LIKE 'load-%'`, [`live:${season}:${a.eventId}`])).rows[0]?.n);
    printMeasure('notif-live-10k', [ms]);
    expect(after - before).toBe(10_000);
    expect(ms).toBeLessThan(60_000);
  });
});

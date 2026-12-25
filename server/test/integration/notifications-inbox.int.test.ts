/**
 * SPEC-19 W10 - the notifications routes through the real pipeline (AC-4 ... AC-7, AC-9, AC-10, AC-11, AC-14, NFR-2):
 * 65 items -> the 60 newest; anonymous reads -> empty / defaults, no new subject, no session cookie; a foreign id is
 * skipped silently; the settings patch merges and refuses `pay`; 61 ids and an oversize body are refused; a key beyond
 * the 60 never comes back (no resurrection); a disabled kind creates nothing, also after it is switched on; service
 * kinds ignore the settings; the 31st read is rate limited; p95 of 60-item reads over 2 000 requests <= 300 ms.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { notificationsOf } from '../../src/endpoints/deps';
import { ownRedis } from './helpers';
import { buildAuthHarness, getJson, guest, listOf, liveItem, payItem, runTag, settingsOf, SEASON, stampItem, type AuthHarness, type Who } from './notifications-support';
import { freshIp } from '../support/authClient';

const redis = ownRedis();
const started = new Date();
const made: string[] = [];
let pool: pg.Pool;
let h: AuthHarness;
const T0 = Date.UTC(2026, 11, 1);

const svc = () => notificationsOf(h.deps).service;
const post = (w: Who, path: string, body: unknown) => h.call(path, { method: 'POST', body, jar: w.jar, ip: freshIp() });
const patch = (w: Who, body: unknown) => h.call('/api/me/notification-settings', { method: 'PATCH', body, jar: w.jar, ip: freshIp() });

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 2 });
  h = await buildAuthHarness(redis as never);
}, 60_000);

afterAll(async () => {
  await pool.query('DELETE FROM notifications WHERE subject = ANY($1::text[])', [made]);
  await pool.query('DELETE FROM notif_settings WHERE subject = ANY($1::text[])', [made]);
  await pool.query('DELETE FROM users WHERE created_at >= $1', [started]);
  await pool.end();
  await redis.deleteByPrefix('auth:rl:');
  await redis.deleteByPrefix('rl:');
  await redis.close();
});

describe('list and read (AC-4, AC-6, AC-9)', () => {
  it('65 items -> the 60 newest, newest first; a key beyond the 60 does not come back; anonymous -> [] without a new subject or session cookie', { timeout: 60_000 }, async () => {
    const w = await guest(h, made);
    for (let i = 0; i < 65; i++) expect((await svc().create(w.subject, stampItem(i, T0 + i * 1_000))).created).toBe(true);
    const items = await listOf(h, w.jar);
    expect(items).toHaveLength(60);
    expect(items[0]?.id).toBe(`stamp:${SEASON}:e64`);
    expect(items[59]?.id).toBe(`stamp:${SEASON}:e5`);
    // e0 fell out of the list; creating it again is a duplicate (the row is the tombstone) and does not show up.
    expect(await svc().create(w.subject, stampItem(0, T0 + 99_000))).toEqual({ created: false, reason: 'duplicate' });
    expect((await listOf(h, w.jar)).some((x) => x.id === `stamp:${SEASON}:e0`)).toBe(false);

    const before = ((await pool.query('SELECT count(*)::int AS n FROM users')).rows[0] as { n: number }).n;
    const anon = await getJson<{ items: unknown[] }>(h, '/api/me/notifications');
    expect(anon.status).toBe(200);
    expect(anon.body.value).toEqual({ items: [] });
    expect(anon.res.headers.get('set-cookie') ?? '').not.toMatch(/session/i);
    expect(((await pool.query('SELECT count(*)::int AS n FROM users')).rows[0] as { n: number }).n).toBe(before);
    const anonSettings = await getJson<{ enabled: boolean }>(h, '/api/me/notification-settings');
    expect(anonSettings.body.value?.enabled).toBe(true);
  });

  it('read: own ids only, foreign and unknown ids skipped silently; `all` marks the rest', async () => {
    const a = await guest(h, made);
    const b = await guest(h, made);
    await svc().create(a.subject, stampItem('r1', T0));
    await svc().create(a.subject, stampItem('r2', T0 + 1));
    await svc().create(b.subject, stampItem('r1', T0));
    const foreign = await post(b, '/api/me/notifications/read', { ids: [`stamp:${SEASON}:er1`, 'nope'] });
    expect(foreign.status).toBe(204);
    expect((await listOf(h, a.jar)).every((x) => !x.read)).toBe(true);
    expect((await listOf(h, b.jar)).every((x) => x.read)).toBe(true);
    expect((await post(a, '/api/me/notifications/read', { ids: [`stamp:${SEASON}:er1`] })).status).toBe(204);
    expect((await listOf(h, a.jar)).map((x) => [x.id.slice(-3), x.read])).toEqual([
      ['er2', false],
      ['er1', true],
    ]);
    expect((await post(a, '/api/me/notifications/read', { all: true })).status).toBe(204);
    expect((await listOf(h, a.jar)).every((x) => x.read)).toBe(true);
  });
});

describe('settings (AC-5, AC-7, AC-10, AC-17)', () => {
  it('patch merges; `pay` and unknown fields -> 400; a disabled kind creates nothing, also after it is switched on; service kinds ignore the settings', async () => {
    const w = await guest(h, made);
    expect((await settingsOf(h, w.jar)).enabled).toBe(true);
    const r = await patch(w, { kinds: { stamp: false } });
    expect(r.status).toBe(200);
    expect(await settingsOf(h, w.jar)).toMatchObject({ enabled: true, kinds: { stamp: false, live: true, reply: true } });
    for (const bad of [{ kinds: { pay: false } }, { kinds: { account: true } }, { enabled: 'yes' }, { extra: 1 }]) {
      const res = await patch(w, bad);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe('validation');
    }
    expect(await svc().create(w.subject, stampItem('s1', T0))).toEqual({ created: false, reason: 'suppressed' });
    expect((await patch(w, { kinds: { stamp: true } })).status).toBe(200);
    expect((await listOf(h, w.jar)).length).toBe(0);
    expect((await svc().create(w.subject, stampItem('s1', T0))).created).toBe(true);

    expect((await patch(w, { enabled: false })).status).toBe(200);
    expect(await svc().create(w.subject, liveItem('l1', T0))).toEqual({ created: false, reason: 'suppressed' });
    expect((await svc().create(w.subject, payItem('o1', T0))).created).toBe(true);
    expect((await listOf(h, w.jar)).map((x) => x.kind).sort()).toEqual(['pay', 'stamp']);
  });
});

describe('streams on air (SPEC-21b): old and new sites', () => {
  it('`?v=2` gets the stream items and switches; without it the answer keeps the old shape; an old row takes the defaults', async () => {
    const w = await guest(h, made);
    const stream = (cls: 'main' | 'tv', at: number) => {
      const item = liveItem('st', at);
      return { ...item, id: `stream:${SEASON}:est:${cls}`, params: { ...item.params, stream: { class: cls } } } as ReturnType<typeof liveItem>;
    };
    expect((await svc().create(w.subject, stream('main', T0))).created).toBe(true);
    expect((await svc().create(w.subject, stream('tv', T0 + 1))).created).toBe(true);
    const list = async (q: string) => (await getJson<{ items: Record<string, unknown>[] }>(h, `/api/me/notifications${q}`, w.jar)).body.value?.items ?? [];
    expect((await list('?v=2')).map((x) => (x.params as { stream: { class: string } }).stream.class)).toEqual(['tv', 'main']);
    expect((await list('')).map((x) => Object.keys(x.params as object).sort())).toEqual([['eventId', 'flagCode', 'midnight']]);

    await pool.query(`INSERT INTO notif_settings (subject, enabled, kinds, updated_at) VALUES ($1, true, $2::jsonb, 0)`, [w.subject, JSON.stringify({ live: true, stamp: false, reply: true, goal: true, streak: true })]);
    const read = async (q: string) => (await getJson<{ kinds: object }>(h, `/api/me/notification-settings${q}`, w.jar)).body.value?.kinds;
    const old = { live: true, stamp: false, reply: true, goal: true, streak: true };
    expect(await read('?v=2')).toEqual({ ...old, streamMain: true, streamTv: true, streamWebcam: false });
    expect(await read('')).toEqual(old);
    const patched = await h.call('/api/me/notification-settings?v=2', { method: 'PATCH', body: { kinds: { streamTv: false } }, jar: w.jar, ip: freshIp() });
    expect(((await patched.json()) as { value: { kinds: object } }).value.kinds).toEqual({ ...old, streamMain: true, streamTv: false, streamWebcam: false });
    // An old site changes its own switch: the answer keeps its shape and the choice of the new one stays.
    const byOld = await patch(w, { kinds: { stamp: true } });
    expect(((await byOld.json()) as { value: { kinds: object } }).value.kinds).toEqual({ ...old, stamp: true });
    expect(await read('?v=2')).toMatchObject({ stamp: true, streamTv: false });
  });
});

describe('limits (AC-11)', () => {
  it('61 ids -> 400; an oversize body -> 400/413; the 31st read in a minute -> rate_limited', async () => {
    const w = await guest(h, made);
    const ids = Array.from({ length: 61 }, (_, i) => `stamp:${SEASON}:x${i}`);
    expect((await post(w, '/api/me/notifications/read', { ids })).status).toBe(400);
    expect([400, 413]).toContain((await post(w, '/api/me/notifications/read', { ids: ['x'.repeat(6_000)] })).status);
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await post(w, '/api/me/notifications/read', { all: true })).status;
    expect(last).toBe(429);
  });
});

describe('load (NFR-2)', () => {
  it('p95 of GET /api/me/notifications with 60 items <= 300 ms over 2 000 requests', { timeout: 120_000 }, async () => {
    // 20 readers × 100 requests: each stays under its `notif-list` row (120 a minute per subject/device, S19-02).
    const readers: Awaited<ReturnType<typeof guest>>[] = [];
    for (let r = 0; r < 20; r++) {
      const w = await guest(h, made);
      await svc().create(w.subject, payItem(`load-${runTag}`, T0));
      for (let i = 0; i < 59; i++) await svc().create(w.subject, stampItem(`ld${i}`, T0 + 1 + i));
      readers.push(w);
    }
    expect(await listOf(h, readers[0]!.jar)).toHaveLength(60);
    const times: number[] = [];
    let next = 0;
    const worker = async () => {
      while (next < 2_000) {
        const w = readers[next % readers.length]!;
        next += 1;
        const t = performance.now();
        const res = await h.call('/api/me/notifications', { jar: w.jar });
        await res.text();
        times.push(performance.now() - t);
        expect(res.status).toBe(200);
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    times.sort((x, y) => x - y);
    const p95 = times[Math.floor(times.length * 0.95)] ?? 0;
    process.stdout.write(`[notifications-inbox] NFR-2 p95=${p95.toFixed(1)}ms p50=${(times[times.length >> 1] ?? 0).toFixed(1)}ms n=${times.length}\n`);
    expect(p95).toBeLessThanOrEqual(300);
  });
});

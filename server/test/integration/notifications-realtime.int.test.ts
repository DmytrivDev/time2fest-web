/**
 * SPEC-19 W10 - the personal channel `notif:<subject>` (AC-8, NFR-1), against the shared Centrifugo (skips with a line
 * naming it when unreachable). What a second open session of the account receives is the channel history
 * (`history: {size: 20}`), read through the server API like `presence-merge` does; the other session's inbox is then a plain GET.
 * - create -> `added`, read -> `read`, settings patch -> `settings` (envelope `{type, id, data: NotifEvent}`);
 * - markRead in one session -> the other session's list shows it read, and the `read` event is on the channel <= 3 s;
 * - 50 sequential changes: p95 of "change returned -> event on the channel" <= 3 s.
 */
import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { notificationsOf } from '../../src/endpoints/deps';
import { ownRedis } from './helpers';
import { buildAuthHarness, CookieJar, emailOf, listOf, SEASON, signedIn, stampItem, type AuthHarness } from './notifications-support';
import { freshIp, waitFor } from '../support/authClient';
import { api, describeRealtime, name } from './realtime-support';

const redis = ownRedis();
const started = new Date();
const made: string[] = [];
let pool: pg.Pool;
let h: AuthHarness;
const T0 = Date.UTC(2026, 11, 1);

type Pub = { data?: { type?: string; id?: string; data?: { type?: string; item?: { id: string }; target?: unknown; settings?: { enabled: boolean } } } };
const historyOf = async (channel: string): Promise<Pub[]> =>
  (((await api('history', { channel, limit: 50 })).json.result as { publications?: Pub[] } | undefined)?.publications ?? []) as Pub[];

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
  await redis.deleteByPrefix('auth:gap:');
  await redis.close();
});

describeRealtime('notif channel (AC-8, NFR-1)', () => {
  it('added / read / settings reach the channel; the other session sees the read', { timeout: 60_000 }, async () => {
    const addr = emailOf('rt');
    const one = new CookieJar();
    const account = await signedIn(h, redis, one, addr, made);
    const two = new CookieJar();
    await signedIn(h, redis, two, addr, made);
    const channel = name('notif', account);
    const svc = notificationsOf(h.deps).service;

    await svc.create(account, stampItem('rt1', T0));
    const added = await waitFor(async () => (await historyOf(channel)).find((p) => p.data?.data?.type === 'added'), 3_000);
    expect(added?.data?.type).toBe('added');
    expect(added?.data?.data?.item?.id).toBe(`stamp:${SEASON}:ert1`);

    const res = await h.call('/api/me/notifications/read', { method: 'POST', body: { all: true }, jar: one, ip: freshIp() });
    expect(res.status).toBe(204);
    const read = await waitFor(async () => (await historyOf(channel)).find((p) => p.data?.data?.type === 'read'), 3_000);
    expect(read?.data?.data?.target).toBe('all');
    expect((await listOf(h, two)).every((x) => x.read)).toBe(true);

    const p = await h.call('/api/me/notification-settings', { method: 'PATCH', body: { enabled: false }, jar: two, ip: freshIp() });
    expect(p.status).toBe(200);
    const settings = await waitFor(async () => (await historyOf(channel)).find((x) => x.data?.data?.type === 'settings'), 3_000);
    expect(settings?.data?.data?.settings?.enabled).toBe(false);
  });

  it('50 changes: p95 of change -> event on the channel <= 3 s', { timeout: 120_000 }, async () => {
    const account = await signedIn(h, redis, new CookieJar(), emailOf('rt50'), made);
    const channel = name('notif', account);
    const svc = notificationsOf(h.deps).service;
    const times: number[] = [];
    for (let i = 0; i < 50; i++) {
      const id = `stamp:${SEASON}:ep${i}`;
      const t = performance.now();
      await svc.create(account, stampItem(`p${i}`, T0 + i));
      const seen = await waitFor(async () => ((await historyOf(channel)).some((p) => p.data?.data?.item?.id === id) ? true : undefined), 5_000, 20);
      expect(seen).toBe(true);
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.floor(times.length * 0.95)] ?? 0;
    process.stdout.write(`[notifications-realtime] NFR-1 p95=${p95.toFixed(0)}ms n=${times.length}\n`);
    expect(p95).toBeLessThanOrEqual(3_000);
  });
});

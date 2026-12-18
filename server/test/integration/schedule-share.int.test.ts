/**
 * "Share my schedule" by a short link (owner decision 2026-12-18) through the real pipeline and this slot's Postgres:
 * no pass → `forbidden`; one link per account (same id again, `showNick` updated); the public read without a session
 * shows the CURRENT schedule (catalog-pruned), nick and flag only with `showNick`, and counts opens; turned off →
 * `not_found/gone` and the next share is a NEW id; unknown / malformed → `not_found`; DELETE without a session →
 * `unauthorized`; deleting the profile row removes the links (FK cascade).
 * The catalog is stubbed: events ev-a (AA) and ev-b (BB) in zone Z1.
 */
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StoredCatalog } from '../../src/catalog/ports';
import { rightsOf } from '../../src/endpoints/deps';
import type { Deps } from '../../src/endpoints/types';
import { DEVICE_COOKIE } from '../../src/platform/device';
import { buildAuthHarness, CookieJar, freshIp, writeProbe, type AuthHarness } from '../support/authClient';
import { ownRedis } from './helpers';

const redis = ownRedis();
const started = new Date();
const run = randomBytes(3).toString('hex');
let pool: pg.Pool;
let h: AuthHarness;

const stored = (): StoredCatalog => ({
  season: null,
  zones: [{ zoneId: 'Z1' }],
  countries: [{ iso: 'AA' }, { iso: 'BB' }],
  cities: [
    { cityId: 'c-a', zoneId: 'Z1', countryIso: 'AA' },
    { cityId: 'c-b', zoneId: 'Z1', countryIso: 'BB' },
  ],
  events: [
    { eventId: 'ev-a', zoneId: 'Z1', countryIso: 'AA' },
    { eventId: 'ev-b', zoneId: 'Z1', countryIso: 'BB' },
  ],
  traditions: [],
});

interface Who {
  jar: CookieJar;
  device: string;
  subject: string;
}
const grant = (device: string) =>
  rightsOf(h.deps).passes.grantPass({
    holder: { device, paymentEmail: `share-${run}-${randomBytes(3).toString('hex')}@example.test` },
    source: 'gift',
    grantRef: `share-${run}-${randomBytes(6).toString('hex')}`,
  });
async function guest(pass = true): Promise<Who> {
  const jar = new CookieJar();
  const res = await writeProbe(h, { jar });
  expect(res.status).toBe(200);
  const subject = ((await res.json()) as { value: { subject: string } }).value.subject;
  const device = jar.get(DEVICE_COOKIE) ?? '';
  if (pass) await grant(device);
  return { jar, device, subject };
}
type Out = { ok: boolean; value?: Record<string, unknown>; error?: { code: string; reason?: string } };
const send = async (path: string, init: { method: string; body?: unknown; jar?: CookieJar }): Promise<{ status: number; cache: string | null; body: Out }> => {
  const res = await h.call(path, { ...init, ip: freshIp() });
  return { status: res.status, cache: res.headers.get('cache-control'), body: (await res.json()) as Out };
};
const share = (w: Who, showNick: boolean) => send('/api/schedule/share', { method: 'POST', body: { showNick }, jar: w.jar });
const unshare = (w: Who) => send('/api/schedule/share', { method: 'DELETE', jar: w.jar });
const read = (id: string) => send(`/api/schedule/share/${id}`, { method: 'GET' });
const setProfile = (w: Who, nick: string | null, flag: string | null, schedule: string[]) =>
  pool.query(
    `INSERT INTO profiles (subject_id, nick, nick_key, flag_code, settings, schedule, updated_at) VALUES ($1, $2, $3, $4, '{}'::jsonb, $5::text[], now())
     ON CONFLICT (subject_id) DO UPDATE SET nick = EXCLUDED.nick, nick_key = EXCLUDED.nick_key, flag_code = EXCLUDED.flag_code, schedule = EXCLUDED.schedule`,
    [w.subject, nick, nick === null ? null : nick.toLowerCase(), flag, schedule],
  );

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 2 });
  h = await buildAuthHarness(redis as never, (deps: Deps) => {
    deps.catalogStore = { read: async () => stored() };
  });
});

afterAll(async () => {
  await pool.query('DELETE FROM schedule_shares WHERE created_at >= $1', [started]);
  await pool.query('DELETE FROM profiles WHERE updated_at >= $1', [started]);
  await pool.query('DELETE FROM passes WHERE grant_ref LIKE $1', [`share-${run}-%`]);
  await pool.query('DELETE FROM users WHERE created_at >= $1', [started]);
  await pool.end();
  await redis.deleteByPrefix('auth:rl:');
  await redis.deleteByPrefix('rl:');
  await redis.close();
});

describe('schedule share links', () => {
  it('no pass → forbidden, nothing stored', async () => {
    const w = await guest(false);
    const r = await share(w, true);
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ ok: false, error: { code: 'forbidden' } });
    expect((await pool.query('SELECT 1 FROM schedule_shares WHERE subject_id = $1', [w.subject])).rowCount).toBe(0);
  });

  it('one link per account; the public read is live, uncached, and hides the nick when asked', async () => {
    const w = await guest();
    await setProfile(w, `Sh${run}`, 'UA', ['ev-a', 'ev-removed']);
    const a = await share(w, true);
    expect(a.status).toBe(200);
    const id = String(a.body.value?.id);
    expect(id).toMatch(/^[23456789abcdefghjkmnpqrstuvwxyz]{10}$/);
    expect((await share(w, true)).body).toEqual({ ok: true, value: { id, showNick: true } });

    const r1 = await read(id);
    expect(r1.status).toBe(200);
    expect(r1.cache).toContain('no-store');
    expect(r1.body).toEqual({ ok: true, value: { nick: `Sh${run}`, flagCode: 'UA', schedule: ['ev-a'] } });
    expect(JSON.stringify(r1.body)).not.toContain(w.subject);

    await setProfile(w, `Sh${run}`, 'UA', ['ev-a', 'ev-b']);
    expect((await share(w, false)).body).toEqual({ ok: true, value: { id, showNick: false } });
    expect((await read(id)).body).toEqual({ ok: true, value: { nick: null, flagCode: null, schedule: ['ev-a', 'ev-b'] } });
    const opens = (await pool.query<{ opens: number }>('SELECT opens FROM schedule_shares WHERE id = $1', [id])).rows[0]?.opens;
    expect(opens).toBe(2);
  });

  it('turned off → gone; sharing again gives a new id; unknown / malformed → not_found', async () => {
    const w = await guest();
    const first = String((await share(w, true)).body.value?.id);
    expect((await unshare(w)).body).toEqual({ ok: true, value: { ok: true } });
    const gone = await read(first);
    expect(gone.status).toBe(404);
    expect(gone.body).toMatchObject({ ok: false, error: { code: 'not_found', reason: 'gone' } });
    const second = String((await share(w, true)).body.value?.id);
    expect(second).not.toBe(first);
    expect((await read(second)).status).toBe(200);
    expect((await read(first)).body).toMatchObject({ error: { reason: 'gone' } });
    for (const bad of ['2345678923', 'ABCDEFGHJK', 'short']) {
      const r = await read(bad);
      expect(r.status).toBe(404);
      expect(r.body.error?.reason).toBeUndefined();
    }
  });

  it('DELETE without a session → unauthorized; a strict body refuses a subject id', async () => {
    expect((await send('/api/schedule/share', { method: 'DELETE', jar: new CookieJar() })).body).toMatchObject({ error: { code: 'unauthorized' } });
    const w = await guest();
    expect((await send('/api/schedule/share', { method: 'POST', body: { showNick: true, subject: 'other' }, jar: w.jar })).body).toMatchObject({
      error: { code: 'validation', reason: 'invalid-input' },
    });
  });

  it('erasing the profile row removes its links (FK cascade); the id then answers not_found', async () => {
    const w = await guest();
    const id = String((await share(w, true)).body.value?.id);
    await pool.query('DELETE FROM profiles WHERE subject_id = $1', [w.subject]);
    expect((await pool.query('SELECT 1 FROM schedule_shares WHERE id = $1', [id])).rowCount).toBe(0);
    expect((await read(id)).body).toMatchObject({ ok: false, error: { code: 'not_found' } });
  });
});

/**
 * SPEC-19 W10 - guest -> account merge and subject data of notifications (AC-12, AC-13, A14):
 * - the registry has the row `notifications`; a real sign-in of a guest jar moves the guest's items to the account
 *   (union by key, read in either), the settings of the guest win only because the account's are the defaults, the
 *   guest keeps nothing; a second run of the row for the pair changes nothing;
 * - an account with its own non-default settings keeps them;
 * - export lists items and settings; erase removes both (through the whole registry, the `auth` row deletes the account).
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runSubjectDataInScope } from '../../src/auth/subjectData';
import { notificationsOf } from '../../src/endpoints/deps';
import { authLinkRegistry } from '../../src/registries/authLinks';
import { subjectDataRegistry } from '../../src/registries/subjectData';
import { ownRedis } from './helpers';
import { buildAuthHarness, CookieJar, emailOf, guest, listOf, SEASON, settingsOf, signedIn, stampItem, liveItem, type AuthHarness } from './notifications-support';

const redis = ownRedis();
const started = new Date();
const made: string[] = [];
let pool: pg.Pool;
let h: AuthHarness;
const T0 = Date.UTC(2026, 11, 1);
const svc = () => notificationsOf(h.deps).service;
const rowCount = async (table: string, subject: string) => ((await pool.query(`SELECT count(*)::int AS n FROM ${table} WHERE subject = $1`, [subject])).rows[0] as { n: number }).n;

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 2 });
  h = await buildAuthHarness(redis as never);
}, 60_000);

afterAll(async () => {
  await pool.query('DELETE FROM notifications WHERE subject = ANY($1::text[])', [made]);
  await pool.query('DELETE FROM notif_settings WHERE subject = ANY($1::text[])', [made]);
  await pool.query('DELETE FROM auth_link_retries WHERE user_id = ANY($1::text[]) OR from_subject = ANY($1::text[])', [made]);
  await pool.query('DELETE FROM users WHERE created_at >= $1', [started]);
  await pool.end();
  await redis.deleteByPrefix('auth:link:');
  await redis.deleteByPrefix('auth:rl:');
  await redis.deleteByPrefix('auth:gap:');
  await redis.close();
});

describe('merge row notifications (AC-12)', () => {
  it('the registry has the row, sorted', () => {
    const keys = authLinkRegistry.map((r) => r.key);
    expect(keys).toContain('notifications');
    expect(keys).toEqual([...keys].sort());
  });

  it('guest 3 items + account 2 (1 shared): union of 4 by key, read in either; guest settings win over default account settings; guest empty; a repeat changes nothing', { timeout: 60_000 }, async () => {
    const addr = emailOf('merge');
    const account = await signedIn(h, redis, new CookieJar(), addr, made);
    const g = await guest(h, made);
    await svc().create(account, stampItem('a', T0));
    await svc().create(account, stampItem('shared', T0 + 10));
    await svc().create(g.subject, stampItem('shared', T0 + 10));
    await svc().create(g.subject, stampItem('g1', T0 + 20));
    await svc().create(g.subject, liveItem('g2', T0 + 30));
    await svc().markRead(g.subject, { ids: [`stamp:${SEASON}:eshared`] });
    await svc().patchSettings(g.subject, { kinds: { live: false } });

    await signedIn(h, redis, g.jar, addr, made); // the real sign-in runs the registry
    const items = await listOf(h, g.jar);
    expect(items.map((x) => x.id)).toEqual([`live:${SEASON}:eg2`, `stamp:${SEASON}:eg1`, `stamp:${SEASON}:eshared`, `stamp:${SEASON}:ea`]);
    expect(items.find((x) => x.id.endsWith('eshared'))?.read).toBe(true);
    expect(await settingsOf(h, g.jar)).toMatchObject({ enabled: true, kinds: { live: false, stamp: true } });
    expect(await rowCount('notifications', g.subject)).toBe(0);
    expect(await rowCount('notif_settings', g.subject)).toBe(0);

    // Second run of the row for the pair: nothing changes.
    const row = authLinkRegistry.find((r) => r.key === 'notifications')!;
    await row.link({ fromSubject: g.subject, toSubject: account, deps: h.deps });
    await row.link({ fromSubject: g.subject, toSubject: account, deps: h.deps });
    expect((await listOf(h, g.jar)).map((x) => x.id)).toHaveLength(4);
    expect(await settingsOf(h, g.jar)).toMatchObject({ kinds: { live: false } });
  });

  it('the account keeps its own non-default settings', async () => {
    const addr = emailOf('keep');
    const account = await signedIn(h, redis, new CookieJar(), addr, made);
    await svc().patchSettings(account, { kinds: { reply: false } });
    const g = await guest(h, made);
    await svc().patchSettings(g.subject, { kinds: { live: false } });
    await svc().create(g.subject, stampItem('k1', T0));
    await signedIn(h, redis, g.jar, addr, made);
    expect(await settingsOf(h, g.jar)).toMatchObject({ kinds: { reply: false, live: true } });
    expect((await listOf(h, g.jar)).map((x) => x.id)).toEqual([`stamp:${SEASON}:ek1`]);
  });
});

describe('subject data (AC-13)', () => {
  it('export lists items and settings; erase removes both', { timeout: 60_000 }, async () => {
    const account = await signedIn(h, redis, new CookieJar(), emailOf('data'), made);
    await svc().create(account, stampItem('d1', T0));
    await svc().create(account, liveItem('d2', T0 + 1));
    await svc().patchSettings(account, { kinds: { goal: false } });

    const exported = await runSubjectDataInScope(h.deps, 'export', account, subjectDataRegistry);
    expect(exported.ok).toBe(true);
    const data = (exported as { results: Record<string, { items: { id: string }[]; settings: { kinds: Record<string, boolean> } | null }> }).results.notifications!;
    expect(data.items.map((x) => x.id)).toEqual([`live:${SEASON}:ed2`, `stamp:${SEASON}:ed1`]);
    expect(data.settings?.kinds.goal).toBe(false);

    const erased = await runSubjectDataInScope(h.deps, 'erase', account, subjectDataRegistry);
    expect(erased.ok).toBe(true);
    expect(await rowCount('notifications', account)).toBe(0);
    expect(await rowCount('notif_settings', account)).toBe(0);
  });
});

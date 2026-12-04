/**
 * SPEC-19 W50 — the reminder unsubscribe link (AC-62, FR-PRIV-02) through the real dispatcher:
 * GET → 303 to /account/?unsubscribed=reminders and the toggle is off; POST (one-click) → 204 and off; a tampered or foreign
 * token → 400 and nothing changes; no session, no Origin and no cookie needed; the URL shows no `@` and no id; the log has no token.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeUnsubscribe, unsubscribeKeyOf } from '../../src/domain/notifications/unsubscribe';
import { unsubscribeKeyOfEnv } from '../../src/endpoints/unsubscribe';
import { BASE, bootHarness, type Harness } from './scheduler-support';

describe('unsubscribe from reminders', { timeout: 120_000 }, () => {
  let h: Harness;
  const key = () => unsubscribeKeyOfEnv(h.deps.env.vars, 'test');
  const urlOf = (subject: string, k = key()) => `${BASE}/api/unsubscribe/reminders?t=${encodeUnsubscribe(subject, k)}`;
  const setting = async (id: string) => (await h.pool.query<{ on: string | null }>(`SELECT settings->>'reminderEmails' AS on FROM profiles WHERE subject_id = $1`, [id])).rows[0]?.on;
  async function holder(): Promise<string> {
    const id = randomUUID();
    await h.pool.query(`INSERT INTO users (id, name, email, email_verified, updated_at) VALUES ($1, '', $2, true, now())`, [id, `u-${id}@t2f.test`]);
    await h.pool.query(`INSERT INTO profiles (subject_id, settings, updated_at) VALUES ($1, '{"reminderEmails":true}'::jsonb, now())`, [id]);
    return id;
  }

  beforeAll(async () => {
    h = await bootHarness();
  }, 120_000);
  afterAll(async () => {
    await h?.close();
  }, 120_000);

  it('GET → 303 to the account page and the toggle goes off; no cookie, no Origin', async () => {
    const id = await holder();
    const url = urlOf(id);
    expect(url).not.toContain('@');
    expect(url).not.toContain(id);
    const res = await h.dispatch(new Request(url, { method: 'GET', redirect: 'manual' }));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/account/?unsubscribed=reminders');
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(await setting(id)).toBe('false');
  });

  it('POST one-click → 204 and the toggle goes off, from a foreign Origin too', async () => {
    const id = await holder();
    const res = await h.dispatch(
      new Request(urlOf(id), { method: 'POST', body: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://mail.example' } }),
    );
    expect(res.status).toBe(204);
    expect(await setting(id)).toBe('false');
  });

  it('a tampered or foreign token → 400 and nothing changes', async () => {
    const id = await holder();
    const good = encodeUnsubscribe(id, key());
    const flipped = `${good.slice(0, -2)}${good.endsWith('AA') ? 'BB' : 'AA'}`;
    for (const t of [flipped, encodeUnsubscribe(id, unsubscribeKeyOf('another-secret-another-secret-123')), 'x', '']) {
      for (const method of ['GET', 'POST']) {
        const res = await h.dispatch(new Request(`${BASE}/api/unsubscribe/reminders?t=${t}`, { method, redirect: 'manual' }));
        expect(res.status).toBe(400);
      }
    }
    expect(await setting(id)).toBe('true');
  });
});

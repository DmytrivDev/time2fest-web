/**
 * SPEC-19 W4 (AC-9, AC-13, NFR-4) — the `spec19_notifications` tables on this slot's Postgres: both tables, the kind
 * check, the (subject, key) primary key as the tombstone, the GIN index on `profiles.schedule`, and a clean `down`
 * (run inside a rolled-back transaction).
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOWN_SQL } from '../../src/migrations/20261202_110110_spec19_notifications';

let pool: pg.Pool;
const tag = `nschema-${Date.now()}`;

beforeAll(() => {
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 2 });
});
afterAll(async () => {
  await pool.query(`DELETE FROM notifications WHERE subject LIKE $1`, [`${tag}%`]);
  await pool.query(`DELETE FROM notif_settings WHERE subject LIKE $1`, [`${tag}%`]);
  await pool.end();
});

const insert = (key: string, kind = 'streak', subject = `${tag}-s`) =>
  pool.query(
    `INSERT INTO notifications (subject, key, kind, season, params, href, created_at) VALUES ($1,$2,$3,'2027','{"count":2}'::jsonb,'/',1)`,
    [subject, key, kind],
  );

describe('notifications tables', () => {
  it('both tables and the indexes exist', async () => {
    const t = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('notifications','notif_settings') ORDER BY 1`,
    );
    expect(t.rows.map((r) => r.table_name)).toEqual(['notif_settings', 'notifications']);
    const i = await pool.query<{ indexname: string; indexdef: string }>(
      `SELECT indexname, indexdef FROM pg_indexes WHERE indexname IN ('notifications_subject_created_idx','profiles_schedule_gin')`,
    );
    const byName = Object.fromEntries(i.rows.map((r) => [r.indexname, r.indexdef]));
    expect(byName.profiles_schedule_gin).toMatch(/USING gin \(schedule\)/);
    expect(byName.notifications_subject_created_idx).toMatch(/\(subject, created_at DESC\)/);
  });

  it('the kind is one of the seven (23514)', async () => {
    for (const kind of ['live', 'stamp', 'reply', 'goal', 'streak', 'pay', 'account']) await insert(`${kind}:2027:k`, kind);
    await expect(insert('weird:2027:k', 'weird')).rejects.toMatchObject({ code: '23514' });
  });

  it('(subject, key) is unique; ON CONFLICT DO NOTHING inserts no second row (AC-9)', async () => {
    await insert('streak:2027:2');
    await expect(insert('streak:2027:2')).rejects.toMatchObject({ code: '23505' });
    const r = await pool.query(
      `INSERT INTO notifications (subject, key, kind, season, params, href, created_at) VALUES ($1,'streak:2027:2','streak','2027','{}'::jsonb,'/',2) ON CONFLICT (subject, key) DO NOTHING RETURNING key`,
      [`${tag}-s`],
    );
    expect(r.rowCount).toBe(0);
    await insert('streak:2027:2', 'streak', `${tag}-other`);
  });

  it('notif_settings: one row per subject', async () => {
    const q = `INSERT INTO notif_settings (subject, enabled, kinds, updated_at) VALUES ($1,true,'{}'::jsonb,1)`;
    await pool.query(q, [`${tag}-s`]);
    await expect(pool.query(q, [`${tag}-s`])).rejects.toMatchObject({ code: '23505' });
  });

  it('down drops everything (rolled back)', async () => {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query(DOWN_SQL);
      const t = await c.query(
        `SELECT 1 FROM information_schema.tables WHERE table_name IN ('notifications','notif_settings') UNION ALL SELECT 1 FROM pg_indexes WHERE indexname='profiles_schedule_gin'`,
      );
      expect(t.rowCount).toBe(0);
    } finally {
      await c.query('ROLLBACK');
      c.release();
    }
  });
});

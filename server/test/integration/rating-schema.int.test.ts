/**
 * SPEC-19 W40 (AC-41, AC-48, AC-63) — the `spec19_rating` tables on this slot's Postgres: one vote per
 * (subject, season, event) with stars 1..5, the snapshot state row per season, the reminder claim key, and a clean
 * `down` (run inside a rolled-back transaction).
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOWN_SQL } from '../../src/migrations/20261204_074501_spec19_rating';

let pool: pg.Pool;
const tag = `rschema-${Date.now()}`;

beforeAll(() => {
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 2 });
});
afterAll(async () => {
  await pool.query(`DELETE FROM rating_votes WHERE subject LIKE $1`, [`${tag}%`]);
  await pool.query(`DELETE FROM rating_state WHERE season LIKE $1`, [`${tag}%`]);
  await pool.query(`DELETE FROM reminder_mails WHERE subject LIKE $1`, [`${tag}%`]);
  await pool.end();
});

const vote = (stars: number, event = 'e1', subject = `${tag}-s`) =>
  pool.query(`INSERT INTO rating_votes (subject, season, event_id, stars, voted_at) VALUES ($1,'2027',$2,$3,1)`, [subject, event, stars]);

describe('rating tables', () => {
  it('the three tables and the season/event index exist', async () => {
    const t = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('rating_votes','rating_state','reminder_mails') ORDER BY 1`,
    );
    expect(t.rows.map((r) => r.table_name)).toEqual(['rating_state', 'rating_votes', 'reminder_mails']);
    const i = await pool.query<{ indexdef: string }>(`SELECT indexdef FROM pg_indexes WHERE indexname='rating_votes_season_event_idx'`);
    expect(i.rows[0]?.indexdef).toMatch(/\(season, event_id\)/);
  });

  it('stars are 1..5 (23514)', async () => {
    await vote(1, 'a');
    await vote(5, 'b');
    await expect(vote(0, 'c')).rejects.toMatchObject({ code: '23514' });
    await expect(vote(6, 'd')).rejects.toMatchObject({ code: '23514' });
  });

  it('one vote per (subject, season, event); an upsert replaces it (AC-41)', async () => {
    await vote(3, 'u');
    await expect(vote(4, 'u')).rejects.toMatchObject({ code: '23505' });
    await pool.query(
      `INSERT INTO rating_votes (subject, season, event_id, stars, voted_at) VALUES ($1,'2027','u',4,2)
       ON CONFLICT (subject, season, event_id) DO UPDATE SET stars = EXCLUDED.stars, voted_at = EXCLUDED.voted_at`,
      [`${tag}-s`],
    );
    const r = await pool.query<{ stars: number }>(`SELECT stars FROM rating_votes WHERE subject=$1 AND event_id='u'`, [`${tag}-s`]);
    expect(r.rows).toEqual([{ stars: 4 }]);
    await vote(2, 'u', `${tag}-other`);
  });

  it('rating_state: one row per season, nullable timestamps (AC-48)', async () => {
    const q = `INSERT INTO rating_state (season) VALUES ($1)`;
    await pool.query(q, [`${tag}-2027`]);
    await expect(pool.query(q, [`${tag}-2027`])).rejects.toMatchObject({ code: '23505' });
    const r = await pool.query(`SELECT dirty_since, last_publish_at, leader_event, leader_msg_at FROM rating_state WHERE season=$1`, [`${tag}-2027`]);
    expect(r.rows[0]).toEqual({ dirty_since: null, last_publish_at: null, leader_event: null, leader_msg_at: null });
  });

  it('reminder_mails: the claim key admits one row per (subject, season, midnight) (AC-63)', async () => {
    const q = `INSERT INTO reminder_mails (subject, season, midnight_ms, claimed_at) VALUES ($1,'2027',$2,1) ON CONFLICT DO NOTHING RETURNING subject`;
    expect((await pool.query(q, [`${tag}-s`, 1000])).rowCount).toBe(1);
    expect((await pool.query(q, [`${tag}-s`, 1000])).rowCount).toBe(0);
    expect((await pool.query(q, [`${tag}-s`, 2000])).rowCount).toBe(1);
    await expect(pool.query(`INSERT INTO reminder_mails (subject, season, midnight_ms) VALUES ($1,'2027',3)`, [`${tag}-s`])).rejects.toMatchObject({ code: '23502' });
  });

  it('down drops everything (rolled back)', async () => {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query(DOWN_SQL);
      const t = await c.query(
        `SELECT 1 FROM information_schema.tables WHERE table_name IN ('rating_votes','rating_state','reminder_mails') UNION ALL SELECT 1 FROM pg_indexes WHERE indexname='rating_votes_season_event_idx'`,
      );
      expect(t.rowCount).toBe(0);
    } finally {
      await c.query('ROLLBACK');
      c.release();
    }
  });
});

/**
 * SPEC-16 AC-58 (OQ-1): the data step of `spec16_chat_moderation` — a stored 50/100 row moves to 100/200, an
 * owner-set value stays, `down` restores 50/100 only for rows still at 100/200. The statements are the migration's own.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CEILING_DOWN_SQL, CEILING_UP_SQL } from '../../src/migrations/20261129_225623_spec16_chat_moderation';

let pool: pg.Pool;
let id: number;
let created = false;
let original: { night: string | null; month: string | null } = { night: null, month: null };

const set = (night: number, month: number) =>
  pool.query(`UPDATE moderation_settings SET night_ceiling_usd = $1, month_ceiling_usd = $2 WHERE id = $3`, [night, month, id]);
const get = async () => {
  const r = await pool.query<{ n: string; m: string }>(`SELECT night_ceiling_usd AS n, month_ceiling_usd AS m FROM moderation_settings WHERE id = $1`, [id]);
  return [Number(r.rows[0]?.n), Number(r.rows[0]?.m)];
};

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 2 });
  const r = await pool.query<{ id: number; n: string | null; m: string | null }>(`SELECT id, night_ceiling_usd AS n, month_ceiling_usd AS m FROM moderation_settings ORDER BY id LIMIT 1`);
  if (r.rows[0]) {
    id = r.rows[0].id;
    original = { night: r.rows[0].n, month: r.rows[0].m };
  } else {
    const ins = await pool.query<{ id: number }>(`INSERT INTO moderation_settings DEFAULT VALUES RETURNING id`);
    id = ins.rows[0]!.id;
    created = true;
  }
});

afterAll(async () => {
  if (created) await pool.query(`DELETE FROM moderation_settings WHERE id = $1`, [id]);
  else await pool.query(`UPDATE moderation_settings SET night_ceiling_usd = $1, month_ceiling_usd = $2 WHERE id = $3`, [original.night, original.month, id]);
  await pool.end();
});

describe('ceiling data step (AC-58)', () => {
  it('the column defaults of a fresh row are 100 / 200', async () => {
    const r = await pool.query<{ column_name: string; column_default: string }>(
      `SELECT column_name, column_default FROM information_schema.columns WHERE table_name = 'moderation_settings' AND column_name IN ('night_ceiling_usd', 'month_ceiling_usd')`,
    );
    const d = Object.fromEntries(r.rows.map((x) => [x.column_name, Number(x.column_default)]));
    expect(d).toEqual({ night_ceiling_usd: 100, month_ceiling_usd: 200 });
  });

  it('up: a stored 50 / 100 row becomes 100 / 200', async () => {
    await set(50, 100);
    await pool.query(CEILING_UP_SQL);
    expect(await get()).toEqual([100, 200]);
  });

  it('up: owner-set values stay (70 / 150, and a half-matching 50 / 150)', async () => {
    await set(70, 150);
    await pool.query(CEILING_UP_SQL);
    expect(await get()).toEqual([70, 150]);
    await set(50, 150);
    await pool.query(CEILING_UP_SQL);
    expect(await get()).toEqual([50, 150]);
  });

  it('down: only a row still at 100 / 200 goes back to 50 / 100; owner-set values stay', async () => {
    await set(100, 200);
    await pool.query(CEILING_DOWN_SQL);
    expect(await get()).toEqual([50, 100]);
    await set(70, 150);
    await pool.query(CEILING_DOWN_SQL);
    expect(await get()).toEqual([70, 150]);
  });
});

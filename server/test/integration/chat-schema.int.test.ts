/**
 * SPEC-15 W5 — the `spec15_chat` tables on this slot's Postgres: three tables exist, a duplicate reaction key is
 * `23505`, `chat_messages` has no IP or fingerprint column (NFR-7), text over 500 characters is rejected, bad enums too.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let pool: pg.Pool;
const tag = `schema-${Date.now()}`;

beforeAll(() => {
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 2 });
});
afterAll(async () => {
  await pool.query(`DELETE FROM chat_reactions WHERE message_id LIKE $1`, [`${tag}%`]);
  await pool.query(`DELETE FROM chat_messages WHERE id LIKE $1`, [`${tag}%`]);
  await pool.end();
});

const insert = (id: string, over: { kind?: string; text?: string; moderation?: string } = {}) =>
  pool.query(
    `INSERT INTO chat_messages (id, room, kind, created_at, text, moderation) VALUES ($1, 'world', $2, 1000, $3, $4)`,
    [id, over.kind ?? 'regular', over.text ?? 'hi', over.moderation ?? 'ok'],
  );

describe('chat tables', () => {
  it('the three tables exist', async () => {
    const r = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE 'chat\\_%' ORDER BY 1`,
    );
    expect(r.rows.map((x) => x.table_name)).toEqual(['chat_messages', 'chat_reactions', 'chat_room_settings']);
  });

  it('chat_messages has no IP or fingerprint column', async () => {
    const r = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'chat_messages'`,
    );
    const names = r.rows.map((x) => x.column_name);
    expect(names).toContain('subject_id');
    expect(names.filter((n) => /ip|fingerprint|address|agent/i.test(n))).toEqual([]);
  });

  it('a duplicate reaction key is 23505', async () => {
    const id = `${tag}-a`;
    await insert(id);
    const add = () =>
      pool.query(`INSERT INTO chat_reactions (message_id, subject_id, reaction, created_at) VALUES ($1, 's1', 'fire', 1)`, [id]);
    await add();
    await expect(add()).rejects.toMatchObject({ code: '23505' });
  });

  it('text of 500 characters is stored, 501 is rejected (23514)', async () => {
    await insert(`${tag}-b`, { text: 'я'.repeat(500) });
    await expect(insert(`${tag}-c`, { text: 'я'.repeat(501) })).rejects.toMatchObject({ code: '23514' });
  });

  it('kind and moderation are enums', async () => {
    await expect(insert(`${tag}-d`, { kind: 'toast' })).rejects.toMatchObject({ code: '23514' });
    await expect(insert(`${tag}-e`, { moderation: 'maybe' })).rejects.toMatchObject({ code: '23514' });
  });

  it('defaults: badges empty, author_deleted false, slow_seconds 0', async () => {
    const id = `${tag}-f`;
    await insert(id);
    const m = await pool.query(`SELECT badges, author_deleted FROM chat_messages WHERE id = $1`, [id]);
    expect(m.rows[0]).toEqual({ badges: [], author_deleted: false });
    const room = `${tag}-room`;
    await pool.query(`INSERT INTO chat_room_settings (room, updated_at) VALUES ($1, 1)`, [room]);
    const s = await pool.query(`SELECT slow_seconds FROM chat_room_settings WHERE room = $1`, [room]);
    expect(s.rows[0].slow_seconds).toBe(0);
    await pool.query(`DELETE FROM chat_room_settings WHERE room = $1`, [room]);
  });
});

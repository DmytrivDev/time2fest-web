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
  for (const t of ['chat_reports', 'chat_queue', 'chat_translations']) await pool.query(`DELETE FROM ${t} WHERE message_id LIKE $1`, [`${tag}%`]);
  await pool.query(`DELETE FROM chat_messages WHERE id LIKE $1`, [`${tag}%`]);
  await pool.end();
});

const insert = (id: string, over: { kind?: string; text?: string; moderation?: string } = {}) =>
  pool.query(
    `INSERT INTO chat_messages (id, room, kind, created_at, text, moderation) VALUES ($1, 'world', $2, 1000, $3, $4)`,
    [id, over.kind ?? 'regular', over.text ?? 'hi', over.moderation ?? 'ok'],
  );

describe('chat tables', () => {
  it('the chat tables exist', async () => {
    const r = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE 'chat\\_%' ORDER BY 1`,
    );
    // SPEC-16 adds chat_moderation_settings (Payload global), chat_queue, chat_reports, chat_translations.
    expect(r.rows.map((x) => x.table_name)).toEqual([
      'chat_messages',
      'chat_moderation_settings',
      'chat_queue',
      'chat_reactions',
      'chat_reports',
      'chat_room_settings',
      'chat_translations',
    ]);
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

  it('SPEC-16: moderation accepts held with held_at / decided_at; other values stay rejected', async () => {
    await insert(`${tag}-h`, { moderation: 'held' });
    await pool.query(`UPDATE chat_messages SET held_at = 5, decided_at = 7 WHERE id = $1`, [`${tag}-h`]);
    const r = await pool.query(`SELECT moderation, held_at, decided_at FROM chat_messages WHERE id = $1`, [`${tag}-h`]);
    expect(r.rows[0]).toEqual({ moderation: 'held', held_at: '5', decided_at: '7' });
    await expect(insert(`${tag}-h2`, { moderation: 'pending' })).rejects.toMatchObject({ code: '23514' });
  });

  it('SPEC-16: the partial held index exists', async () => {
    const r = await pool.query<{ indexdef: string }>(`SELECT indexdef FROM pg_indexes WHERE indexname = 'chat_messages_held_idx'`);
    expect(r.rows[0]?.indexdef).toMatch(/held_at.*WHERE.*held/s);
  });

  it('SPEC-16: chat_reports key is (message_id, reporter); a repeat is 23505', async () => {
    const ins = () => pool.query(`INSERT INTO chat_reports (message_id, reporter, room, created_at) VALUES ($1, 'r1', 'world', 1)`, [`${tag}-rep`]);
    await ins();
    await expect(ins()).rejects.toMatchObject({ code: '23505' });
    await pool.query(`INSERT INTO chat_reports (message_id, reporter, room, created_at) VALUES ($1, 'r2', 'world', 1)`, [`${tag}-rep`]);
  });

  it('SPEC-16: chat_queue is keyed by message, kind and state are enums, reporters default 0', async () => {
    const ins = (kind: string, state: string, id = `${tag}-q`) =>
      pool.query(`INSERT INTO chat_queue (message_id, room, kind, state, first_at, last_at) VALUES ($1, 'world', $2, $3, 1, 1)`, [id, kind, state]);
    await ins('held', 'open');
    const r = await pool.query(`SELECT reporters, restored_at FROM chat_queue WHERE message_id = $1`, [`${tag}-q`]);
    expect(r.rows[0]).toEqual({ reporters: 0, restored_at: null });
    await expect(ins('held', 'open')).rejects.toMatchObject({ code: '23505' });
    await expect(ins('toast', 'open', `${tag}-q2`)).rejects.toMatchObject({ code: '23514' });
    await expect(ins('report', 'done', `${tag}-q3`)).rejects.toMatchObject({ code: '23514' });
    await ins('report', 'auto-hidden', `${tag}-q4`);
  });

  it('SPEC-16: translation text of 1500 characters is stored, 1501 is rejected; key is (message_id, to_lang)', async () => {
    const ins = (to: string, text: string) =>
      pool.query(`INSERT INTO chat_translations (message_id, to_lang, text, created_at) VALUES ($1, $2, $3, 1)`, [`${tag}-t`, to, text]);
    await ins('en', 'я'.repeat(1500));
    await expect(ins('es', 'я'.repeat(1501))).rejects.toMatchObject({ code: '23514' });
    await expect(ins('en', 'x')).rejects.toMatchObject({ code: '23505' });
  });

  it('SPEC-16: chat_moderation_settings has the AC-25 columns', async () => {
    const r = await pool.query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_name = 'chat_moderation_settings'`);
    const names = r.rows.map((x) => x.column_name);
    for (const c of ['new_author_messages', 'hold_new_authors_rooms', 'review_hold_minutes', 'fallback_slow_seconds', 'spike_per_minute', 'spike_slow_seconds', 'report_limit', 'report_window_minutes', 'night_report_hide', 'unattended_world_slow_seconds', 'comment_pass_percent', 'quiet_pass_percent']) expect(names).toContain(c);
    expect(names).not.toContain('translate_limit');
  });

  it('quiet mode: `depth` is a nullable smallint; the stored settings row has the mark', async () => {
    const col = await pool.query(`SELECT data_type, is_nullable FROM information_schema.columns WHERE table_name = 'chat_messages' AND column_name = 'depth'`);
    expect(col.rows).toEqual([{ data_type: 'smallint', is_nullable: 'YES' }]);
    const mark = await pool.query(`SELECT column_default FROM information_schema.columns WHERE table_name = 'chat_moderation_settings' AND column_name = 'quiet_pass_percent'`);
    expect(mark.rows).toEqual([{ column_default: '30' }]);
    expect((await pool.query(`SELECT 1 FROM chat_moderation_settings WHERE quiet_pass_percent IS NULL`)).rows).toEqual([]);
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

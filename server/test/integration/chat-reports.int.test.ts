/**
 * SPEC-16 W31 — `POST /api/chat/reports` in process (AC-26…AC-30, EC-6, EC-7, NFR-5, NFR-6). Seams (chat-support):
 * recorded channel, frozen server clock, chat moderation settings fake (defaults: 10 per 10 min, night hide at 3).
 * Messages are seeded straight into Postgres; reporters are real guests.
 * - 3 subjects → one queue item with reporters 3; a repeat → ok, no new row, the rate untouched;
 * - 10 new reports ok, the 11th `rate_limited` (`retryAfterMs` > 0) and not stored; ok again after 10 min;
 * - unknown / other room / system / hidden / held / deleted → `not_found`; own → ok, no row, no item;
 * - unattended on: the 3rd TRUSTED reporter hides the message (room `update hidden`, item `auto-hidden`); off: stays `ok`;
 *   [А20]: fresh guests' reports go to the queue but never hide; an account counts as trusted;
 * - S16-03/S16-05: a hide blanks the quotes of the message in replies and drops its translations; a restore brings
 *   the quotes back; an author delete drops the translations;
 *   EC-6 (3 reports before the mode, the next one hides); EC-7 (after an owner restore only newer reports count);
 * - oversized body refused before the handler; log capture has no text, nick or subject id.
 */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chatOf } from '../../src/endpoints/deps';
import { buildChatHarness, chatGuest, cleanSubjects, type ChatHarness, type Person } from './chat-support';

const run = randomBytes(3).toString('hex');
const started = new Date();
const made: string[] = [];
const AUTHOR = `subj-${run}-author`;
const AUTHOR_NICK = `nick${run}`;
let c: ChatHarness;
let seq = 0;
let version = 2_000_000_000;

interface Answer {
  status: number;
  ok: boolean;
  value?: unknown;
  error?: { code: string; reason?: string; retryAfterMs?: number };
}

const chat = () => chatOf(c.h.deps);

async function report(p: Person, body: Record<string, unknown>): Promise<Answer> {
  const res = await c.h.call('/api/chat/reports', { body, jar: p.jar, ip: p.ip });
  return { status: res.status, ...((await res.json()) as Omit<Answer, 'status'>) };
}

interface Seed {
  room?: string;
  kind?: 'regular' | 'system';
  moderation?: 'ok' | 'hidden' | 'held';
  deleted?: boolean;
  subject?: string;
}

/** A shown message (by `AUTHOR` unless given); returns its id. */
async function seed(s: Seed = {}): Promise<string> {
  seq += 1;
  const id = `${run}-m${seq}`;
  const createdAt = c.now() - 60_000 - seq;
  const system = s.kind === 'system';
  await c.pool.query(
    `INSERT INTO chat_messages (id, room, kind, created_at, subject_id, author_id, nick, flag_code, badges, lang, text, system, moderation, deleted_at, published_at, held_at)
     VALUES ($1, $2, $3, $4, $5, NULL, $6, $7, '{}', $8, $9, $10::jsonb, $11, $12, $13, $14)`,
    [
      id,
      s.room ?? 'world',
      system ? 'system' : 'regular',
      createdAt,
      system ? null : (s.subject ?? AUTHOR),
      system ? null : AUTHOR_NICK,
      system ? null : 'PL',
      system ? null : 'en',
      system ? null : `secret text ${id}`,
      system ? JSON.stringify({ kind: 'midnight', zone: 'UTC+2' }) : null,
      s.moderation ?? 'ok',
      s.deleted ? createdAt + 10 : null,
      s.moderation === 'held' ? null : createdAt + 5,
      s.moderation === 'held' ? createdAt : null,
    ],
  );
  return id;
}

const reportRows = async (messageId: string) => Number((await c.pool.query('SELECT count(*)::int AS n FROM chat_reports WHERE message_id = $1', [messageId])).rows[0].n);
const byReporter = async (reporter: string) => Number((await c.pool.query('SELECT count(*)::int AS n FROM chat_reports WHERE reporter = $1', [reporter])).rows[0].n);
const item = async (messageId: string) =>
  (await c.pool.query('SELECT kind, state, reporters, restored_at FROM chat_queue WHERE message_id = $1', [messageId])).rows[0] as
    | { kind: string; state: string; reporters: number; restored_at: string | null }
    | undefined;
const moderation = async (id: string) => String((await c.pool.query('SELECT moderation FROM chat_messages WHERE id = $1', [id])).rows[0].moderation);
const hiddenEvents = (id: string) =>
  c.published.filter((e) => {
    const d = e.envelope.data as { type?: string; id?: string; patch?: { moderation?: string } };
    return e.classKey !== 'user' && d.type === 'update' && d.id === id && d.patch?.moderation === 'hidden';
  });
const setMode = (on: boolean) => {
  version += 1;
  chat().mode.apply({ on, version });
  expect(chat().mode.unattended()).toBe(on);
};

let people: Person[] = [];

beforeAll(async () => {
  c = await buildChatHarness();
  people = [];
  for (let i = 0; i < 8; i += 1) people.push(await chatGuest(c, `rep${i}`, made));
  // [А20]: people 0…4 are trusted reporters (3 earlier ok messages each, not new authors); 5…7 stay fresh guests.
  for (const p of people.slice(0, 5)) for (let k = 0; k < 3; k += 1) await seed({ room: 'country:PL', subject: p.subject });
}, 120_000);

afterAll(async () => {
  setMode(false);
  await chat().publisher.settled();
  await c.pool.query('DELETE FROM chat_reports WHERE message_id LIKE $1 OR reporter = ANY($2::text[])', [`${run}%`, made]);
  await c.pool.query('DELETE FROM chat_queue WHERE message_id LIKE $1', [`${run}%`]);
  await c.pool.query('DELETE FROM chat_translations WHERE message_id LIKE $1', [`${run}%`]);
  await c.pool.query('DELETE FROM chat_messages WHERE id LIKE $1', [`${run}%`]);
  await cleanSubjects(c, made, started);
  await c.pool.end();
  await c.close();
});

describe('aggregation (AC-26, AC-27)', () => {
  it('3 subjects → one item with reporters 3; a repeat changes nothing', { timeout: 30_000 }, async () => {
    setMode(false);
    const id = await seed();
    for (const p of people.slice(0, 3)) {
      const r = await report(p, { room: 'world', messageId: id });
      expect(r).toMatchObject({ status: 200, ok: true, value: null });
    }
    expect(await item(id)).toMatchObject({ kind: 'report', state: 'open', reporters: 3 });
    const before = await byReporter(people[0]!.subject);
    const again = await report(people[0]!, { room: 'world', messageId: id });
    expect(again).toMatchObject({ status: 200, ok: true });
    expect(await reportRows(id)).toBe(3);
    expect(await item(id)).toMatchObject({ reporters: 3 });
    expect(await byReporter(people[0]!.subject)).toBe(before);
    expect(await moderation(id)).toBe('ok');
  });
});

describe('rate (AC-28)', () => {
  it('10 new reports ok (repeats free), the 11th rate_limited and not stored, ok after 10 min', { timeout: 60_000 }, async () => {
    setMode(false);
    const p = people[7]!;
    const ids: string[] = [];
    for (let i = 0; i < 12; i += 1) ids.push(await seed());
    for (let i = 0; i < 10; i += 1) {
      expect(await report(p, { room: 'world', messageId: ids[i] })).toMatchObject({ status: 200, ok: true });
      if (i === 0) expect(await report(p, { room: 'world', messageId: ids[0] })).toMatchObject({ status: 200, ok: true });
      await c.advance(1_000);
    }
    const limited = await report(p, { room: 'world', messageId: ids[10] });
    expect(limited.status).toBe(429);
    expect(limited.error?.code).toBe('rate_limited');
    expect(limited.error?.retryAfterMs).toBeGreaterThan(0);
    expect(await reportRows(ids[10]!)).toBe(0);
    expect(await item(ids[10]!)).toBeUndefined();
    await c.advance(10 * 60_000);
    expect(await report(p, { room: 'world', messageId: ids[10] })).toMatchObject({ status: 200, ok: true });
    expect(await reportRows(ids[10]!)).toBe(1);
  });
});

describe('targets (AC-29)', () => {
  it('invalid targets → not_found; own → ok without a record', { timeout: 30_000 }, async () => {
    const p = people[3]!;
    const country = await seed({ room: 'country:PL' });
    const system = await seed({ kind: 'system' });
    const hidden = await seed({ moderation: 'hidden' });
    const held = await seed({ moderation: 'held' });
    const deleted = await seed({ deleted: true });
    const cases: [string, string][] = [
      [`${run}-nope`, 'world'],
      [country, 'world'],
      [system, 'world'],
      [hidden, 'world'],
      [held, 'world'],
      [deleted, 'world'],
    ];
    for (const [messageId, room] of cases) {
      const r = await report(p, { room, messageId });
      expect(r.status, messageId).toBe(404);
      expect(r.error?.code).toBe('not_found');
      expect(await reportRows(messageId)).toBe(0);
    }
    const own = await seed({ subject: p.subject });
    expect(await report(p, { room: 'world', messageId: own })).toMatchObject({ status: 200, ok: true });
    expect(await reportRows(own)).toBe(0);
    expect(await item(own)).toBeUndefined();
  });
});

describe('night rule (AC-30, EC-6, EC-7)', () => {
  it("reports never hide the project's own message (owner decision 2026-12-30)", { timeout: 30_000 }, async () => {
    setMode(true);
    const id = await seed();
    await c.pool.query(`UPDATE chat_messages SET badges = '{owner}' WHERE id = $1`, [id]);
    for (const p of people.slice(0, 4)) expect(await report(p, { room: 'world', messageId: id })).toMatchObject({ ok: true });
    expect(await moderation(id)).toBe('ok');
    expect(await item(id)).toMatchObject({ state: 'open', reporters: 4 });
  });

  it('unattended on: the 3rd reporter hides the message (update hidden, auto-hidden)', { timeout: 30_000 }, async () => {
    setMode(true);
    const id = await seed();
    for (const p of people.slice(0, 2)) expect(await report(p, { room: 'world', messageId: id })).toMatchObject({ ok: true });
    expect(await moderation(id)).toBe('ok');
    c.published.length = 0;
    expect(await report(people[2]!, { room: 'world', messageId: id })).toMatchObject({ ok: true });
    await chat().publisher.settled();
    expect(await moderation(id)).toBe('hidden');
    expect(hiddenEvents(id)).toHaveLength(1);
    expect(await item(id)).toMatchObject({ state: 'auto-hidden', reporters: 3 });
    // A further report on the hidden message → not_found.
    expect((await report(people[3]!, { room: 'world', messageId: id })).error?.code).toBe('not_found');

    // EC-7: the owner restores; a new report counts from the restore, so it does not hide.
    await c.advance(1_000);
    const restored = await chat().ownerQueue.act(id, 'restore');
    expect(restored).toMatchObject({ ok: true, changed: true });
    expect(await moderation(id)).toBe('ok');
    await c.advance(1_000);
    c.published.length = 0;
    expect(await report(people[4]!, { room: 'world', messageId: id })).toMatchObject({ ok: true });
    await chat().publisher.settled();
    expect(await moderation(id)).toBe('ok');
    expect(hiddenEvents(id)).toHaveLength(0);
    expect(await item(id)).toMatchObject({ state: 'open', reporters: 4 });
  });

  it('[А19]: an owner dismiss of a report on a shown message sets the count base; earlier reports stop counting', { timeout: 30_000 }, async () => {
    setMode(false);
    const id = await seed();
    for (const p of people.slice(0, 2)) expect(await report(p, { room: 'world', messageId: id })).toMatchObject({ ok: true });
    await c.advance(1_000);
    expect(await chat().ownerQueue.act(id, 'dismiss')).toMatchObject({ ok: true, changed: true, state: 'closed', moderation: 'ok' });
    expect(await item(id)).toMatchObject({ state: 'closed', restored_at: String(c.now()) });
    await c.advance(1_000);
    setMode(true);
    c.published.length = 0;
    // 2 reports before the dismiss + 1 after: below the night threshold of 3 counted from the dismiss.
    expect(await report(people[2]!, { room: 'world', messageId: id })).toMatchObject({ ok: true });
    await chat().publisher.settled();
    expect(await moderation(id)).toBe('ok');
    expect(hiddenEvents(id)).toHaveLength(0);
    expect(await item(id)).toMatchObject({ state: 'open', reporters: 3 });
    setMode(false);
  });

  it('unattended off: 3 reporters leave the message shown; EC-6: on, the next report hides it',{ timeout: 30_000 }, async () => {
    setMode(false);
    const id = await seed();
    for (const p of people.slice(0, 3)) expect(await report(p, { room: 'world', messageId: id })).toMatchObject({ ok: true });
    await chat().publisher.settled();
    expect(await moderation(id)).toBe('ok');
    expect(await item(id)).toMatchObject({ state: 'open', reporters: 3 });
    setMode(true);
    c.published.length = 0;
    expect(await report(people[3]!, { room: 'world', messageId: id })).toMatchObject({ ok: true });
    await chat().publisher.settled();
    expect(await moderation(id)).toBe('hidden');
    expect(hiddenEvents(id)).toHaveLength(1);
    expect(await item(id)).toMatchObject({ state: 'auto-hidden', reporters: 4 });
    setMode(false);
  });
});

describe('trusted reporters only ([А20], S16-01)', () => {
  it('3 fresh guests → queue item, no hide; an account and 2 non-new authors → hidden', { timeout: 60_000 }, async () => {
    setMode(true);
    const id = await seed();
    for (const p of people.slice(5, 8)) expect(await report(p, { room: 'world', messageId: id })).toMatchObject({ ok: true });
    await chat().publisher.settled();
    expect(await moderation(id)).toBe('ok');
    expect(await item(id)).toMatchObject({ state: 'open', reporters: 3 });
    // An account (a guest that signed up): trusted without any message.
    const account = await chatGuest(c, 'acct', made);
    await c.pool.query('UPDATE users SET is_anonymous = false WHERE id::text = $1', [account.subject]);
    expect(await report(account, { room: 'world', messageId: id })).toMatchObject({ ok: true });
    expect(await report(people[0]!, { room: 'world', messageId: id })).toMatchObject({ ok: true });
    await chat().publisher.settled();
    expect(await moderation(id)).toBe('ok');
    c.published.length = 0;
    expect(await report(people[1]!, { room: 'world', messageId: id })).toMatchObject({ ok: true });
    await chat().publisher.settled();
    expect(await moderation(id)).toBe('hidden');
    expect(hiddenEvents(id)).toHaveLength(1);
    expect(await item(id)).toMatchObject({ state: 'auto-hidden', reporters: 6 });
    setMode(false);
  });
});

describe('hidden text leaves replies and translations (S16-03, S16-05)', () => {
  const quoteOf = async (replyId: string) => (await c.pool.query('SELECT reply_to FROM chat_messages WHERE id = $1', [replyId])).rows[0].reply_to as { id: string; nick: string; excerpt: string };
  const translations = async (id: string) => Number((await c.pool.query('SELECT count(*)::int AS n FROM chat_translations WHERE message_id = $1', [id])).rows[0].n);
  async function replyTo(target: string): Promise<string> {
    seq += 1;
    const id = `${run}-r${seq}`;
    await c.pool.query(
      `INSERT INTO chat_messages (id, room, kind, created_at, subject_id, nick, flag_code, badges, lang, text, reply_to, moderation, published_at)
       VALUES ($1, 'world', 'regular', $2, $3, 'replier', 'PL', '{}', 'en', 'a reply', $4::jsonb, 'ok', $2)`,
      [id, c.now() - 1_000, people[6]!.subject, JSON.stringify({ id: target, nick: AUTHOR_NICK, excerpt: `secret text ${target}` })],
    );
    return id;
  }

  it('hide blanks the quote and drops translations; restore brings the quote back; history shows no excerpt', { timeout: 30_000 }, async () => {
    setMode(false);
    const id = await seed();
    const reply = await replyTo(id);
    await c.pool.query(`INSERT INTO chat_translations (message_id, to_lang, text, created_at) VALUES ($1, 'fr', 'traduit', $2)`, [id, c.now()]);
    expect(await report(people[5]!, { room: 'world', messageId: id })).toMatchObject({ ok: true });
    expect(await chat().ownerQueue.hideShown(id, 'auto-hidden')).toBe(true);
    expect(await quoteOf(reply)).toEqual({ id, nick: '', excerpt: '' });
    expect(await translations(id)).toBe(0);
    const history = await c.h.call(`/api/chat/rooms/world/history?limit=100`, { jar: people[7]!.jar, ip: people[7]!.ip });
    expect(history.status).toBe(200);
    expect(JSON.stringify(await history.json())).not.toContain(`secret text ${id}`);
    expect(await chat().ownerQueue.act(id, 'restore')).toMatchObject({ ok: true, changed: true, moderation: 'ok' });
    expect(await quoteOf(reply)).toEqual({ id, nick: AUTHOR_NICK, excerpt: `secret text ${id}` });
  });

  it('an author delete drops the cached translations', { timeout: 30_000 }, async () => {
    const id = await seed({ subject: people[5]!.subject });
    await c.pool.query(`INSERT INTO chat_translations (message_id, to_lang, text, created_at) VALUES ($1, 'es', 'traducido', $2)`, [id, c.now()]);
    expect(await chat().messages.markDeleted(await chat().db(), id, people[5]!.subject, c.now())).toBe(true);
    expect(await translations(id)).toBe(0);
  });
});

describe('body limit and logs (NFR-5, NFR-6)', () => {
  it('a 1.1 KB body is refused before the handler', async () => {
    // As in chat-send: the platform body limit (`20-validate`) answers 400 / invalid-input, not 413.
    const r = await report(people[5]!, { room: 'world', messageId: 'x'.repeat(1_100) });
    expect(r.status).toBe(400);
    expect(r.error).toMatchObject({ code: 'validation', reason: 'invalid-input' });
  });

  it('log lines carry no text, nick or subject id', () => {
    const logged = JSON.stringify(c.logs);
    expect(logged).not.toContain('secret text');
    expect(logged).not.toContain(AUTHOR_NICK);
    expect(logged).not.toContain(AUTHOR);
    for (const p of people) {
      expect(logged).not.toContain(p.subject);
      expect(logged).not.toContain(p.nick);
    }
  });
});

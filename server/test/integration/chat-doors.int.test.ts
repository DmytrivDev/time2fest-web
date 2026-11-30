/**
 * SPEC-15 W38 (AC-52, AC-7 door half): the chat test doors in the `test` class — `chat-seed` inserts and publishes,
 * `chat-slow` sets the room's slow mode (two sends 5 s apart → `slow-mode`, `retryAfterMs` ≈ 10 000), `chat-traffic`
 * writes scripted messages and reactions and `chat-flush` publishes one `update` with the final counts; `reset` empties
 * the chat tables and the `chat:*` keys. 404 outside `test` is the production e2e's job (`doors-404.e2e.ts`).
 *
 * SPEC-16 W42 (AC-55): `chat-ai` — the controllable AI is wired in this class and answers `ok` by default (a stack with
 * no AI URL is not in `fallback`); `down` / `slow` per task move the provider layer, `verdict` scores the next answers,
 * `ceiling` exhausts / lifts the spend ceiling, `decide` applies the owner queue action to a held message; `chat-spike`
 * sends a burst through the real send service (new authors held, trusted ones not; the spike slow mode follows);
 * `reset` also empties reports, queue items, translations and puts the AI back to `ok`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chatOf, moderationOf } from '../../src/endpoints/deps';
import type { ModerationDeps } from '../../src/endpoints/types';
import { buildChatHarness, chatGuest, cleanSubjects, send, type ChatHarness, type Person } from './chat-support';
import { testDeps } from './helpers';

let c: ChatHarness;
const made: string[] = [];
const started = new Date();

interface Answer {
  status: number;
  ok: boolean;
  value?: Record<string, unknown>;
  error?: { code: string; reason?: string };
}
const door = async (path: string, body: unknown): Promise<Answer> => {
  const res = await c.h.call(`/api/_test/chat/${path}`, { body });
  return { status: res.status, ...((await res.json()) as Omit<Answer, 'status'>) };
};
const dataOf = (room: string) =>
  c.published
    .filter((e) => (room === 'world' ? e.classKey === 'chat:world' : e.key === room.slice('country:'.length)))
    .map((e) => e.envelope.data as { type?: string; id?: string; seconds?: number; messages?: { id: string }[]; patch?: { reactions?: Record<string, { count: number }> } });

async function history(room: string, p?: Person): Promise<Record<string, unknown>[]> {
  const res = await c.h.call(`/api/chat/rooms/${encodeURIComponent(room)}/history?limit=100`, p ? { jar: p.jar, ip: p.ip } : {});
  expect(res.status).toBe(200);
  return ((await res.json()) as { value: { messages: Record<string, unknown>[] } }).value.messages;
}

beforeAll(async () => {
  c = await buildChatHarness();
}, 60_000);

afterAll(async () => {
  await cleanSubjects(c, made, started);
  await c.pool.query(`DELETE FROM chat_room_settings WHERE room IN ('country:PL', 'country:DE')`);
  await c.pool.end();
  await c.close();
});

describe('chat-seed', () => {
  it('inserts regular and system messages at the given time and publishes them; history shows them', { timeout: 30_000 }, async () => {
    const at = c.now() - 60_000;
    const r = await door('seed', {
      room: 'country:FR',
      messages: [
        { text: 'Bonne année !', nick: 'Amélie', flagCode: 'FR', createdAt: at, badges: ['pass'] },
        { system: { kind: 'announcement', text: 'Seeded announcement' }, createdAt: at + 1 },
      ],
    });
    expect(r.status).toBe(200);
    const ids = r.value!.ids as string[];
    expect(ids).toHaveLength(2);
    const shown = await history('country:FR');
    const regular = shown.find((m) => m.id === ids[0])!;
    expect(regular).toMatchObject({ kind: 'regular', createdAt: at, text: 'Bonne année !', author: { nick: 'Amélie', flagCode: 'FR', badges: ['pass'] } });
    expect(shown.find((m) => m.id === ids[1])).toMatchObject({ kind: 'system', system: { kind: 'announcement', text: 'Seeded announcement' } });
    const published = dataOf('country:FR').filter((d) => d.type === 'messages').flatMap((d) => d.messages!.map((m) => m.id));
    expect(published).toEqual(expect.arrayContaining(ids));
    const stamped = await c.pool.query<{ n: string }>('SELECT count(*) AS n FROM chat_messages WHERE id = ANY($1::text[]) AND published_at IS NOT NULL', [ids]);
    expect(Number(stamped.rows[0]!.n)).toBe(2);
  });

  it('P14b board extras: reply by index or stored quote, reaction counts, deleted', { timeout: 30_000 }, async () => {
    const at = c.now() - 30_000;
    const r = await door('seed', {
      room: 'country:ES',
      messages: [
        { text: '¿Cuánto falta para medianoche?', nick: 'Lucía', flagCode: 'ES', createdAt: at, reactions: { heart: 2, clap: 5 } },
        { text: 'Diez minutos', nick: 'Pablo', flagCode: 'ES', createdAt: at + 1, replyTo: 0 },
        { text: 'Hola', nick: 'Ana', flagCode: 'ES', createdAt: at + 2, replyTo: { id: 'ambient:x', nick: 'Даша', excerpt: 'Скільки ще?' } },
        { text: 'oops', nick: 'Sofía', flagCode: 'ES', createdAt: at + 3, deleted: true, reactions: { fire: 1 } },
      ],
    });
    expect(r.status).toBe(200);
    const ids = r.value!.ids as string[];
    const shown = await history('country:ES');
    const byId = (id: string) => shown.find((m) => m.id === id)!;
    expect(byId(ids[0]!).reactions).toEqual({ heart: { count: 2 }, clap: { count: 5 } });
    expect(byId(ids[1]!).replyTo).toEqual({ id: ids[0], nick: 'Lucía', excerpt: '¿Cuánto falta para medianoche?' });
    expect(byId(ids[2]!).replyTo).toEqual({ id: 'ambient:x', nick: 'Даша', excerpt: 'Скільки ще?' });
    expect(byId(ids[3]!)).toMatchObject({ deleted: true, author: { nick: 'Sofía' } });
    expect(byId(ids[3]!).text).toBeUndefined();
    // A reply index must point at an earlier regular element of the same call.
    const bad = await door('seed', { room: 'country:ES', messages: [{ text: 'x', nick: 'n', flagCode: 'ES', replyTo: 0 }] });
    expect(bad.status).toBe(400);
    await c.pool.query(`DELETE FROM chat_reactions WHERE message_id = ANY($1::text[])`, [ids]);
    await c.pool.query(`DELETE FROM chat_messages WHERE room = 'country:ES'`);
  });

  it('an invalid room, an unknown field and a refused system kind are validation errors', async () => {
    expect((await door('seed', { room: 'mars', messages: [{ text: 'x', nick: 'n', flagCode: 'UA' }] })).status).toBe(400);
    expect((await door('seed', { room: 'world', messages: [{ text: 'x', nick: 'n', flagCode: 'UA', toast: 5 }] })).status).toBe(400);
    expect((await door('seed', { room: 'world', messages: [{ system: { kind: 'toast', amount: 5 } }] })).status).toBe(400);
    expect((await door('traffic', { room: 'world', extra: 1 })).status).toBe(400);
  });
});

describe('chat-slow (AC-7 door half)', () => {
  it('slow 15 s: a row and a slow-mode event; two sends 5 s apart -> slow-mode with retryAfterMs ≈ 10000', { timeout: 30_000 }, async () => {
    const r = await door('slow', { room: 'country:PL', seconds: 15 });
    expect(r).toMatchObject({ status: 200, value: { room: 'country:PL', seconds: 15 } });
    expect(dataOf('country:PL')).toContainEqual(expect.objectContaining({ type: 'slow-mode', seconds: 15 }));
    const row = await c.pool.query<{ slow_seconds: number }>(`SELECT slow_seconds FROM chat_room_settings WHERE room = 'country:PL'`);
    expect(row.rows[0]!.slow_seconds).toBe(15);

    const p = await chatGuest(c, 'slow', made);
    await c.advance(3_000);
    expect((await send(c, p, { room: 'country:PL', text: 'first' })).status).toBe(200);
    await c.advance(5_000);
    const second = await send(c, p, { room: 'country:PL', text: 'second' });
    expect(second.status).toBe(429);
    expect(second.error).toMatchObject({ code: 'rate_limited', reason: 'slow-mode' });
    expect(Math.abs(second.error!.retryAfterMs! - 10_000)).toBeLessThanOrEqual(1_000);

    // seconds: 0 lifts it.
    expect((await door('slow', { room: 'country:PL', seconds: 0 })).status).toBe(200);
    await c.advance(3_000);
    expect((await send(c, p, { room: 'country:PL', text: 'third' })).status).toBe(200);
  });
});

describe('chat-traffic + chat-flush (AC-24 door)', () => {
  it('messages are published; 500 reactions give no update until the flush, then exactly one with the final count', { timeout: 60_000 }, async () => {
    const r = await door('traffic', { room: 'country:DE', messages: 3, reactions: 500 });
    expect(r.status).toBe(200);
    const ids = r.value!.messageIds as string[];
    const target = r.value!.messageId as string;
    expect(ids).toHaveLength(3);
    expect(target).toBe(ids[2]);
    expect(r.value!.reactions).toBe(500);
    const published = dataOf('country:DE').filter((d) => d.type === 'messages').flatMap((d) => d.messages!.map((m) => m.id));
    expect(published).toEqual(expect.arrayContaining(ids));
    const updates = () => dataOf('country:DE').filter((d) => d.type === 'update' && d.id === target);
    expect(updates()).toHaveLength(0);

    expect((await door('flush', {})).status).toBe(200);
    expect(updates()).toHaveLength(1);
    expect(updates()[0]!.patch!.reactions).toEqual({ fireworks: { count: 500 } });
    const shown = (await history('country:DE')).find((m) => m.id === target)!;
    expect(shown.reactions).toEqual({ fireworks: { count: 500 } });

    // A second flush with nothing dirty publishes nothing more.
    expect((await door('flush', {})).status).toBe(200);
    expect(updates()).toHaveLength(1);

    // Reactions on a named message spread over real time; an unknown message is not_found.
    const more = await door('traffic', { room: 'country:DE', reactions: 20, messageId: ids[0], reaction: 'heart', durationMs: 200 });
    expect(more).toMatchObject({ status: 200, value: { messageId: ids[0], reactions: 20 } });
    expect((await door('traffic', { room: 'country:DE', reactions: 1, messageId: 'nope' })).status).toBe(404);
    await door('flush', {});
    expect(dataOf('country:DE').filter((d) => d.type === 'update' && d.id === ids[0]).at(-1)!.patch!.reactions).toEqual({ heart: { count: 20 } });
  });
});

describe('chat-ai (SPEC-16 AC-55)', () => {
  /** The container-built moderation of a stack with no AI URL (real verdict and translation services on the fake). */
  let real: ModerationDeps;
  let harnessModeration: ModerationDeps;
  const states = (r: Answer) => (r.value!.statuses as { task: string; state: string }[]).map((x) => `${x.task}:${x.state}`);
  const verdictOf = (text: string) => real.verdict.verdict({ kind: 'message', text });

  beforeAll(() => {
    harnessModeration = c.h.deps.moderation!;
    real = moderationOf(testDeps());
    c.h.deps.moderation = real;
  });
  afterAll(async () => {
    await door('ai', { mode: 'ok', ceiling: 'lifted', verdict: 'allow' });
    c.h.deps.moderation = harnessModeration;
  });

  it('defaults to ok: both tasks available without an AI URL; allow verdict, synthetic translation', { timeout: 30_000 }, async () => {
    expect(real.layer.state('moderation').state).not.toBe('fallback');
    const r = await door('ai', { mode: 'ok' });
    expect(r.status).toBe(200);
    expect(states(r)).toEqual(['moderation:available', 'translation:available']);
    expect(r.value!.ai).toMatchObject({ moderation: { mode: 'ok' }, translation: { mode: 'ok' }, score: null, synthetic: true });
    expect(await verdictOf('Happy New Year from Kyiv')).toMatchObject({ outcome: 'allow', source: 'primary' });
    const t = await real.translate.translate({ text: 'Привіт', to: 'en' });
    expect(t).toMatchObject({ ok: true, text: '[en] Привіт' });
  });

  it('down per task: the task is in fallback when the door answers; ok brings it back', { timeout: 30_000 }, async () => {
    const down = await door('ai', { target: 'moderation', mode: 'down' });
    expect(states(down)).toEqual(['moderation:fallback', 'translation:available']);
    expect((await verdictOf('Happy New Year')).source).toBe('fallback');
    const both = await door('ai', { target: 'translation', mode: 'down' });
    expect(states(both)).toEqual(['moderation:fallback', 'translation:fallback']);
    const back = await door('ai', { mode: 'ok' });
    expect(states(back)).toEqual(['moderation:available', 'translation:available']);
    expect((await verdictOf('Happy New Year')).source).toBe('primary');
  });

  it('slow <ms>: answers after ms; longer than the per-call budget → the fallback filter decides', { timeout: 30_000 }, async () => {
    const r = await door('ai', { target: 'translation', mode: 'slow', ms: 300 });
    expect(r.value!.ai).toMatchObject({ translation: { mode: 'slow', ms: 300 }, moderation: { mode: 'ok' } });
    const t0 = Date.now();
    expect(await real.translate.translate({ text: 'Bonjour', to: 'en' })).toMatchObject({ ok: true, text: '[en] Bonjour' });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(290);
    await door('ai', { target: 'moderation', mode: 'slow', ms: 5_000 });
    expect((await verdictOf('Happy New Year')).source).toBe('fallback');
    await door('ai', { mode: 'ok' });
  });

  it('verdict knobs: block for the next answer only, review in the chat band, allow clears', { timeout: 30_000 }, async () => {
    expect((await door('ai', { verdict: 'block', next: 1 })).value!.ai).toMatchObject({ score: { value: 1, left: 1 } });
    expect(await verdictOf('Happy New Year')).toMatchObject({ outcome: 'block', source: 'primary' });
    expect((await verdictOf('Happy New Year')).outcome).toBe('allow');
    await door('ai', { verdict: 'review' });
    expect((await verdictOf('Happy New Year')).outcome).toBe('review');
    expect((await verdictOf('Happy New Year')).outcome).toBe('review');
    expect((await door('ai', { verdict: 'allow' })).value!.ai).toMatchObject({ score: null });
    expect((await verdictOf('Happy New Year')).outcome).toBe('allow');
  });

  it('ceiling exhausted / lifted', { timeout: 30_000 }, async () => {
    const on = await door('ai', { ceiling: 'exhausted' });
    expect(on.value!.ceilingReached).toBe(true);
    expect(real.spend.reached()).toBe(true);
    const off = await door('ai', { ceiling: 'lifted' });
    expect(off.value!.ceilingReached).toBe(false);
    expect(real.spend.reached()).toBe(false);
  });

  it('strict body: slow needs ms, ms only with slow, target needs a mode, next needs a verdict, something to do, no extras', async () => {
    for (const body of [{ mode: 'slow' }, { mode: 'ok', ms: 5 }, { target: 'moderation' }, { next: 2 }, {}, { mode: 'ok', extra: 1 }, { mode: 'slow', ms: 0 }, { decide: { messageId: 'x', action: 'nope' } }]) {
      expect((await door('ai', body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it('decide: the owner queue action releases a review-held message; unknown item → 404', { timeout: 30_000 }, async () => {
    c.h.deps.moderation = harnessModeration;
    try {
      c.setVerdict('review');
      const p = await chatGuest(c, 'decide', made);
      await c.advance(3_000);
      const sent = await send(c, p, { room: 'country:IT', text: 'held for review' });
      expect(sent).toMatchObject({ status: 200, value: { moderation: 'held' } });
      const r = await door('ai', { decide: { messageId: sent.value!.id, action: 'restore' } });
      expect(r).toMatchObject({ status: 200, value: { decided: { messageId: sent.value!.id, changed: true, moderation: 'ok' } } });
      expect(dataOf('country:IT').filter((d) => d.type === 'messages').flatMap((d) => d.messages!.map((m) => m.id))).toContain(sent.value!.id);
      expect((await door('ai', { decide: { messageId: 'nope', action: 'hide' } })).status).toBe(404);
    } finally {
      c.setVerdict('allow');
      c.h.deps.moderation = real;
    }
  });
});

describe('chat-spike (SPEC-16 AC-55)', () => {
  it('new authors in a hold room are held, trusted ones are not; a spike above the threshold turns slow mode on', { timeout: 60_000 }, async () => {
    c.setChatModeration({ holdNewAuthorsRooms: ['country:IT'], spikePerMinute: 5, spikeSlowSeconds: 20 });
    try {
      const fresh = await door('spike', { room: 'country:IT', perMinute: 360, authors: 'new', seconds: 1 });
      expect(fresh).toMatchObject({ status: 200, value: { room: 'country:IT', sent: 6, accepted: { ok: 0, held: 6, hidden: 0 }, refused: {} } });
      const trusted = await door('spike', { room: 'country:IT', perMinute: 240, authors: 'trusted', seconds: 1 });
      expect(trusted).toMatchObject({ status: 200, value: { sent: 4, accepted: { ok: 4, held: 0, hidden: 0 }, refused: {} } });
      await chatOf(c.h.deps).hold.settled();
      // The frozen clock keeps every send in one second: the next completed second sees the spike.
      await c.advance(2_000);
      await chatOf(c.h.deps).slowMode.tick(c.now());
      const db = await chatOf(c.h.deps).db();
      expect(await chatOf(c.h.deps).slowMode.effective(db, 'country:IT')).toBe(20);
      expect(dataOf('country:IT')).toContainEqual(expect.objectContaining({ type: 'slow-mode', seconds: 20 }));
    } finally {
      c.setChatModeration({ holdNewAuthorsRooms: [], spikePerMinute: 300, spikeSlowSeconds: 10 });
      await c.pool.query(`DELETE FROM chat_messages WHERE subject_id LIKE 'spike-%'`);
      await c.pool.query(`DELETE FROM profiles WHERE subject_id LIKE 'spike-%'`);
      await c.pool.query(`DELETE FROM author_ids WHERE subject_id LIKE 'spike-%'`);
    }
  });

  it('strict body and limits', async () => {
    for (const body of [{ room: 'country:IT', perMinute: 6_000, authors: 'new', seconds: 60 }, { room: 'country:IT', perMinute: 10, authors: 'old', seconds: 1 }, { room: 'country:IT', perMinute: 10, authors: 'new', seconds: 1, extra: 1 }]) {
      expect((await door('spike', body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await door('spike', { room: 'nowhere', perMinute: 10, authors: 'new', seconds: 1 })).status).toBe(400);
  });
});

describe('reset (AC-52)', () => {
  it('empties the chat tables and the chat:* keys (Redis and the node memory store)', { timeout: 120_000 }, async () => {
    await door('seed', { room: 'world', messages: [{ text: 'before reset', nick: 'Reset', flagCode: 'UA' }] });
    await door('slow', { room: 'world', seconds: 5 });
    await c.redis.set('chat:int:probe', '1', 60_000);
    await c.h.deps.memory.set('chat:rooms:probe', '[]', 60_000);
    chatOf(c.h.deps).faults.apply({ dbWrite: false, publish: true });
    // SPEC-16: a report, a queue item, a cached translation and the AI down.
    const at = c.now();
    await c.pool.query(`INSERT INTO chat_reports (message_id, reporter, room, created_at) VALUES ('m-reset', 'r-reset', 'world', $1)`, [at]);
    await c.pool.query(`INSERT INTO chat_queue (message_id, room, kind, state, reporters, first_at, last_at) VALUES ('m-reset', 'world', 'report', 'open', 1, $1, $1)`, [at]);
    await c.pool.query(`INSERT INTO chat_translations (message_id, to_lang, text, created_at) VALUES ('m-reset', 'en', 'x', $1)`, [at]);
    expect((await door('ai', { mode: 'down' })).status).toBe(200);

    expect((await c.h.call('/api/_test/reset', { body: {} })).status).toBe(200);
    expect(moderationOf(c.h.deps).layer.state('moderation').state).not.toBe('fallback');
    expect((await door('ai', { verdict: 'allow' })).value!.ai).toMatchObject({ moderation: { mode: 'ok' }, translation: { mode: 'ok' } });
    for (const t of ['chat_messages', 'chat_reactions', 'chat_room_settings', 'chat_reports', 'chat_queue', 'chat_translations']) {
      const n = await c.pool.query<{ n: string }>(`SELECT count(*) AS n FROM ${t}`);
      expect(Number(n.rows[0]!.n), t).toBe(0);
    }
    expect(await c.redis.get('chat:int:probe')).toBeNull();
    expect(await c.h.deps.memory.get('chat:rooms:probe')).toBeNull();
    expect(chatOf(c.h.deps).faults.get().publish).toBe(false);
  });
});

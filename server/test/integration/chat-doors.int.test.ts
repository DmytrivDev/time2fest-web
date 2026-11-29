/**
 * SPEC-15 W38 (AC-52, AC-7 door half): the chat test doors in the `test` class — `chat-seed` inserts and publishes,
 * `chat-slow` sets the room's slow mode (two sends 5 s apart → `slow-mode`, `retryAfterMs` ≈ 10 000), `chat-traffic`
 * writes scripted messages and reactions and `chat-flush` publishes one `update` with the final counts; `reset` empties
 * the chat tables and the `chat:*` keys. 404 outside `test` is the production e2e's job (`doors-404.e2e.ts`).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chatOf } from '../../src/endpoints/deps';
import { buildChatHarness, chatGuest, cleanSubjects, send, type ChatHarness, type Person } from './chat-support';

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

describe('reset (AC-52)', () => {
  it('empties the chat tables and the chat:* keys (Redis and the node memory store)', { timeout: 120_000 }, async () => {
    await door('seed', { room: 'world', messages: [{ text: 'before reset', nick: 'Reset', flagCode: 'UA' }] });
    await door('slow', { room: 'world', seconds: 5 });
    await c.redis.set('chat:int:probe', '1', 60_000);
    await c.h.deps.memory.set('chat:rooms:probe', '[]', 60_000);
    chatOf(c.h.deps).faults.apply({ dbWrite: false, publish: true });

    expect((await c.h.call('/api/_test/reset', { body: {} })).status).toBe(200);
    for (const t of ['chat_messages', 'chat_reactions', 'chat_room_settings']) {
      const n = await c.pool.query<{ n: string }>(`SELECT count(*) AS n FROM ${t}`);
      expect(Number(n.rows[0]!.n), t).toBe(0);
    }
    expect(await c.redis.get('chat:int:probe')).toBeNull();
    expect(await c.h.deps.memory.get('chat:rooms:probe')).toBeNull();
    expect(chatOf(c.h.deps).faults.get().publish).toBe(false);
  });
});

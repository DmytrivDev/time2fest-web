/**
 * SPEC-15 W23 — `POST /api/chat/react` and `DELETE /api/chat/messages/:id` in process (AC-10, AC-22, AC-23, AC-25,
 * AC-28, AC-29, AC-40) and the planner decision "node restarted → the next reaction on the same message gives the
 * correct total": a reaction whose `update` was never flushed is still counted by the next node's `update` and by history.
 * Seams (chat-support): catalog, switches, verdict fake, recorded channel, frozen server clock.
 */
import { randomBytes } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createChatLimits } from '../../src/chat/limits';
import { createChatActionsService } from '../../src/chat/service';
import { createChatUpdates } from '../../src/chat/updates';
import { chatReactRoute } from '../../src/endpoints/chatReact';
import { chatRemoveRoute } from '../../src/endpoints/chatRemove';
import { chatOf, rightsOf } from '../../src/endpoints/deps';
import { DEFAULT_SWITCHES } from '../../src/domain/site/switches';
import { rateLimitRegistry } from '../../src/registries/rateLimits';
import { routeRegistry } from '../../src/registries/routes';
import { buildChatHarness, chatGuest, cleanSubjects, send, type ChatHarness, type Person } from './chat-support';

const run = randomBytes(3).toString('hex');
const started = new Date();
const made: string[] = [];
let c: ChatHarness;

interface Answer {
  status: number;
  ok: boolean;
  value?: unknown;
  error?: { code: string; reason?: string; retryAfterMs?: number; message?: string };
}

async function answer(res: Response): Promise<Answer> {
  return { status: res.status, ...((await res.json()) as Omit<Answer, 'status'>) };
}

const react = async (p: Person, body: Record<string, unknown>) => answer(await c.h.call('/api/chat/react', { body, jar: p.jar, ip: p.ip }));
const remove = async (p: Person, id: string) =>
  answer(await c.h.call(`/api/chat/messages/${encodeURIComponent(id)}`, { method: 'DELETE', jar: p.jar, ip: p.ip }));

/** The message as the viewer's history shows it. */
async function inHistory(p: Person, room: string, id: string): Promise<Record<string, unknown> | undefined> {
  const res = await c.h.call(`/api/chat/rooms/${encodeURIComponent(room)}/history`, { jar: p.jar, ip: p.ip });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { value: { messages: Record<string, unknown>[] } };
  return body.value.messages.find((m) => m.id === id);
}

const countOf = async (p: Person, room: string, id: string, reaction: string) =>
  ((await inHistory(p, room, id))?.reactions as Record<string, { count: number }> | undefined)?.[reaction]?.count ?? 0;

const updatesOf = (id: string) =>
  c.published
    .map((e) => e.envelope.data as { type?: string; id?: string; patch?: { reactions?: Record<string, { count: number; mine?: boolean }> } })
    .filter((d) => d.type === 'update' && d.id === id);

/** A message of `p` in `room`, published (the recording channel settles at once). */
async function message(p: Person, room: string, text: string): Promise<string> {
  await c.advance(3_000);
  const r = await send(c, p, { room, text });
  expect(r.status).toBe(200);
  await chatOf(c.h.deps).publisher.settled();
  return r.value!.id;
}

beforeAll(async () => {
  c = await buildChatHarness();
}, 60_000);

afterEach(() => {
  c.setSwitches({ chat: true, chatRooms: {} });
  c.setVerdict('allow');
});

afterAll(async () => {
  await cleanSubjects(c, made, started);
  await c.pool.query('DELETE FROM chat_reactions WHERE message_id LIKE $1', [`${run}%`]);
  await c.pool.query('DELETE FROM chat_messages WHERE id LIKE $1', [`${run}%`]);
  await c.pool.end();
  await c.close();
});

describe('registries (AC-40)', () => {
  it('react and remove routes and rate rows', () => {
    expect(routeRegistry).toContain(chatReactRoute);
    expect(routeRegistry).toContain(chatRemoveRoute);
    expect(chatReactRoute).toMatchObject({ method: 'POST', path: '/api/chat/react', subject: 'required', maxBodyBytes: 4_096, rateLimit: 'chat-react' });
    expect(chatRemoveRoute).toMatchObject({ method: 'DELETE', path: '/api/chat/messages/:id', subject: 'required', rateLimit: 'chat-remove' });
    expect(rateLimitRegistry.find((r) => r.key === 'chat-react')).toMatchObject({ keys: ['subject'], onStoreDown: 'memory' });
    expect(rateLimitRegistry.find((r) => r.key === 'chat-remove')).toMatchObject({ limit: 30, windowMs: 60_000, keys: ['subject'], onStoreDown: 'memory' });
  });
});

describe('react (AC-22, AC-23, AC-25)', () => {
  it('AC-22: on, on, off -> 1, 1, 0; unknown reaction id -> validation/invalid-input', { timeout: 30_000 }, async () => {
    const author = await chatGuest(c, 'rauth', made);
    const fan = await chatGuest(c, 'rfan', made);
    const id = await message(author, 'country:UA', 'react to me');
    const body = { room: 'country:UA', messageId: id, reaction: 'heart', on: true };
    expect(await react(fan, body)).toMatchObject({ status: 200, ok: true });
    expect(await countOf(fan, 'country:UA', id, 'heart')).toBe(1);
    expect(await react(fan, body)).toMatchObject({ status: 200, ok: true });
    expect(await countOf(fan, 'country:UA', id, 'heart')).toBe(1);
    expect(await react(fan, { ...body, on: false })).toMatchObject({ status: 200, ok: true });
    expect(await countOf(fan, 'country:UA', id, 'heart')).toBe(0);
    const bad = await react(fan, { ...body, reaction: 'thumbs-down' });
    expect(bad.status).toBe(400);
    expect(bad.error).toMatchObject({ code: 'validation', reason: 'invalid-input' });
  });

  it('AC-23: hidden, deleted, system, unknown and other-room targets -> not_found', { timeout: 30_000 }, async () => {
    const author = await chatGuest(c, 'tgt', made);
    const fan = await chatGuest(c, 'tfan', made);
    c.setVerdict('block');
    const hidden = await message(author, 'world', 'hidden one');
    c.setVerdict('allow');
    const deleted = await message(author, 'world', 'deleted one');
    expect((await remove(author, deleted)).status).toBe(200);
    const system = `${run}-sys`;
    await c.pool.query(
      `INSERT INTO chat_messages (id, room, kind, created_at, system, moderation) VALUES ($1, 'world', 'system', $2, $3::jsonb, 'ok')`,
      [system, c.now(), JSON.stringify({ kind: 'announcement', text: 'hello' })],
    );
    const elsewhere = await message(author, 'country:PL', 'other room');
    const cases = [hidden, deleted, system, `${run}-unknown`, elsewhere];
    for (const messageId of cases) {
      const r = await react(fan, { room: 'world', messageId, reaction: 'clap', on: true });
      expect(r.status, messageId).toBe(404);
      expect(r.error).toEqual({ code: 'not_found' });
    }
  });

  it('S15-04: a banned subject cannot react (forbidden/banned), as it cannot send', { timeout: 30_000 }, async () => {
    const author = await chatGuest(c, 'rba', made);
    const p = await chatGuest(c, 'rbb', made);
    const id = await message(author, 'world', 'react to me');
    await rightsOf(c.h.deps).bans.ban({ kind: 'guest', subject: p.subject, by: 'test' });
    const r = await react(p, { room: 'world', messageId: id, reaction: 'heart', on: true });
    expect(r.status).toBe(403);
    expect(r.error).toMatchObject({ code: 'forbidden', reason: 'banned' });
    expect(await countOf(author, 'world', id, 'heart')).toBe(0);
  });

  it('AC-25: the 31st reaction in a minute -> rate_limited with retryAfterMs > 0', { timeout: 60_000 }, async () => {
    const author = await chatGuest(c, 'lim', made);
    const fan = await chatGuest(c, 'limf', made);
    const id = await message(author, 'world', 'many reactions');
    for (let i = 0; i < 30; i += 1) {
      const r = await react(fan, { room: 'world', messageId: id, reaction: 'clap', on: i % 2 === 0 });
      expect(r.status, `reaction ${i + 1}`).toBe(200);
    }
    const r = await react(fan, { room: 'world', messageId: id, reaction: 'clap', on: true });
    expect(r.status).toBe(429);
    expect(r.error?.code).toBe('rate_limited');
    expect(r.error?.retryAfterMs).toBeGreaterThan(0);
    // The window follows the server clock: a minute later reactions are accepted again.
    await c.advance(60_000);
    expect((await react(fan, { room: 'world', messageId: id, reaction: 'clap', on: true })).status).toBe(200);
  });
});

describe('remove (AC-28, AC-29)', () => {
  it('AC-28: own message -> deleted, one deleted event; a repeat is ok with no event', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'del', made);
    const id = await message(p, 'world', 'delete me');
    const before = c.published.length;
    expect(await remove(p, id)).toMatchObject({ status: 200, ok: true });
    await chatOf(c.h.deps).publisher.settled();
    const deletedEvents = () => c.published.filter((e) => (e.envelope.data as { type?: string; id?: string }).type === 'deleted' && (e.envelope.data as { id?: string }).id === id);
    expect(deletedEvents()).toHaveLength(1);
    expect(c.published.length).toBe(before + 1);
    const row = await c.pool.query('SELECT deleted_at FROM chat_messages WHERE id = $1', [id]);
    expect(Number(row.rows[0]?.deleted_at)).toBe(c.now());
    expect(await remove(p, id)).toMatchObject({ status: 200, ok: true });
    expect(deletedEvents()).toHaveLength(1);
    const seen = await inHistory(p, 'world', id);
    expect(seen).toMatchObject({ id, deleted: true });
    expect(seen && 'text' in seen).toBe(false);
  });

  it('AC-28: an own hidden message is deleted without a channel event', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'delh', made);
    c.setVerdict('block');
    const id = await message(p, 'world', 'hidden delete');
    c.setVerdict('allow');
    const before = c.published.length;
    expect((await remove(p, id)).status).toBe(200);
    expect(c.published.length).toBe(before);
  });

  it('AC-28, S15-02: a deleted message leaves no nick or excerpt in the replies quoting it', { timeout: 30_000 }, async () => {
    const author = await chatGuest(c, 'qa', made);
    const replier = await chatGuest(c, 'qr', made);
    const id = await message(author, 'world', 'secret words to be deleted');
    await c.advance(3_000);
    const r = await send(c, replier, { room: 'world', text: 'answering', replyToId: id });
    expect(r.status).toBe(200);
    const replyId = r.value!.id;
    expect((await inHistory(replier, 'world', replyId))?.replyTo).toMatchObject({ id, excerpt: 'secret words to be deleted' });
    expect((await remove(author, id)).status).toBe(200);
    const quote = (await c.pool.query<{ reply_to: { id: string; nick: string; excerpt: string } }>('SELECT reply_to FROM chat_messages WHERE id = $1', [replyId])).rows[0]?.reply_to;
    expect(quote).toEqual({ id, nick: '', excerpt: '' });
    expect(JSON.stringify(await inHistory(replier, 'world', replyId))).not.toContain('secret words');
  });

  it("AC-29: someone else's message -> forbidden; unknown id -> not_found", { timeout: 30_000 }, async () => {
    const author = await chatGuest(c, 'own', made);
    const other = await chatGuest(c, 'oth', made);
    const id = await message(author, 'world', 'not yours');
    const r = await remove(other, id);
    expect(r.status).toBe(403);
    expect(r.error).toEqual({ code: 'forbidden' });
    expect((await c.pool.query('SELECT deleted_at FROM chat_messages WHERE id = $1', [id])).rows[0]?.deleted_at).toBeNull();
    const unknown = await remove(other, `${run}-nope`);
    expect(unknown.status).toBe(404);
    expect(unknown.error).toEqual({ code: 'not_found' });
  });
});

describe('chat switched off (AC-10)', () => {
  it('send, react and remove -> unavailable/chat-closed; history is still served', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'closed', made);
    const fan = await chatGuest(c, 'closedf', made);
    const id = await message(p, 'country:DE', 'before the switch');
    c.setSwitches({ chatRooms: { 'country:DE': false } });
    await c.advance(3_000);
    const sent = await send(c, p, { room: 'country:DE', text: 'closed' });
    const reacted = await react(fan, { room: 'country:DE', messageId: id, reaction: 'heart', on: true });
    const removed = await remove(p, id);
    for (const r of [sent, reacted, removed]) {
      expect(r.status).toBe(503);
      expect(r.error).toEqual({ code: 'unavailable', reason: 'chat-closed' });
    }
    expect(await inHistory(p, 'country:DE', id)).toMatchObject({ id, text: 'before the switch' });
    c.setSwitches({ chatRooms: {} });
  });
});

describe('node restarted (planner decision, AC-24)', () => {
  it('a reaction whose update was never flushed is counted by the next node: its update and history carry both', { timeout: 30_000 }, async () => {
    const author = await chatGuest(c, 'rst', made);
    const first = await chatGuest(c, 'rst1', made);
    const second = await chatGuest(c, 'rst2', made);
    const chat = chatOf(c.h.deps);
    const id = await message(author, 'world', 'restart me');
    // Node A accepts the reaction (row written, message marked dirty) and dies before its tick: the mark is lost.
    expect((await react(first, { room: 'world', messageId: id, reaction: 'fireworks', on: true })).status).toBe(200);
    chat.updates.clear();
    expect(updatesOf(id)).toHaveLength(0);

    // Node B: a fresh update ticker (empty memory) over the same database, publisher and fast store.
    await c.advance(1_000);
    const updates = createChatUpdates({
      db: chat.db,
      messages: chat.messages,
      reactions: chat.reactions,
      publisher: chat.publisher,
      fast: () => c.h.deps.redis,
      clock: { now: () => c.now() },
      nodeId: `restarted-${run}`,
    });
    const nodeB = createChatActionsService({
      config: chat.config,
      db: chat.db,
      messages: chat.messages,
      reactions: chat.reactions,
      settings: chat.settings,
      publisher: chat.publisher,
      updates,
      limits: createChatLimits({ fast: () => c.h.deps.redis, memory: c.h.deps.memory, settings: chat.settings, messages: chat.messages, config: chat.config }),
      clock: { now: () => c.now() },
      catalogIsos: async () => new Set(['UA', 'PL', 'DE', 'FR', 'IT', 'ES']),
      switches: async () => ({ ...DEFAULT_SWITCHES, chatRooms: {} }),
      authorIdOf: async () => 'unused',
      channelOf: () => 'chat:world',
      log: c.h.deps.log,
    });
    const r = await nodeB.react({ subject: second.subject, room: 'world', messageId: id, reaction: 'fireworks', on: true });
    expect(r.ok).toBe(true);
    expect(updates.pending()).toBe(1);
    await updates.tick(c.now());
    await chat.publisher.settled();
    const published = updatesOf(id);
    expect(published).toHaveLength(1);
    expect(published[0]?.patch?.reactions).toEqual({ fireworks: { count: 2 } });
    expect(await countOf(first, 'world', id, 'fireworks')).toBe(2);
  });
});

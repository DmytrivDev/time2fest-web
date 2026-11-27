/**
 * SPEC-15 W17 — `chat-send` idempotency and rows (AC-9, AC-40). The same `clientId` twice (the second with another text)
 * → the identical response, one row, one channel event; two parallel → one `ok`, one `conflict` / `in-progress`.
 * The registries carry the `chat-send` rate row (per subject, memory fallback) and the idempotency row (`chat`).
 */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chatSendRoute } from '../../src/endpoints/chatSend';
import { idemKey } from '../../src/platform/idempotency';
import { idempotencyRegistry } from '../../src/registries/idempotency';
import { rateLimitRegistry } from '../../src/registries/rateLimits';
import { routeRegistry } from '../../src/registries/routes';
import { buildChatHarness, chatGuest, cleanSubjects, eventsOf, send, type ChatHarness } from './chat-support';

const run = randomBytes(3).toString('hex');
const started = new Date();
const made: string[] = [];
let c: ChatHarness;

beforeAll(async () => {
  c = await buildChatHarness();
}, 60_000);

afterAll(async () => {
  await cleanSubjects(c, made, started);
  await c.pool.end();
  await c.close();
});

describe('registries (AC-40)', () => {
  it('route, rate row and idempotency row', () => {
    expect(routeRegistry).toContain(chatSendRoute);
    expect(chatSendRoute).toMatchObject({ method: 'POST', path: '/api/chat/send', subject: 'required', maxBodyBytes: 4_096, rateLimit: 'chat-send', idempotency: 'chat-send' });
    expect(rateLimitRegistry.find((r) => r.key === 'chat-send')).toMatchObject({ keys: ['subject'], onStoreDown: 'memory' });
    expect(idempotencyRegistry).toContainEqual({ method: 'chat-send', retention: 'chat' });
  });
});

describe('idempotent send (AC-9)', () => {
  it('a repeat with the same clientId (other text) -> identical response, one row, one channel event', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'idem', made);
    await c.advance(3_000);
    const clientId = `idem-${run}`;
    const first = await send(c, p, { clientId, room: 'world', text: 'first text' });
    expect(first.status).toBe(200);
    const second = await send(c, p, { clientId, room: 'world', text: 'other text' });
    expect(second).toEqual(first);
    expect((await c.pool.query('SELECT id FROM chat_messages WHERE subject_id = $1', [p.subject])).rowCount).toBe(1);
    expect(eventsOf(c, first.value!.id)).toHaveLength(1);
    // The record is the platform's `chat` retention class (24 h, platform idempotency tests).
    expect(await c.redis.get(idemKey(p.subject, 'chat-send', clientId))).toContain(first.value!.id);
  });

  it('two parallel sends with one clientId -> one ok, one conflict/in-progress', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'par', made);
    await c.advance(3_000);
    const clientId = `par-${run}`;
    const answers = await Promise.all([
      send(c, p, { clientId, room: 'world', text: 'parallel' }),
      send(c, p, { clientId, room: 'world', text: 'parallel' }),
    ]);
    const ok = answers.filter((a) => a.ok);
    const busy = answers.filter((a) => !a.ok);
    expect(ok).toHaveLength(1);
    expect(busy).toHaveLength(1);
    expect(busy[0]?.status).toBe(409);
    expect(busy[0]?.error).toMatchObject({ code: 'conflict', reason: 'in-progress' });
    expect((await c.pool.query('SELECT id FROM chat_messages WHERE subject_id = $1', [p.subject])).rowCount).toBe(1);
  });
});

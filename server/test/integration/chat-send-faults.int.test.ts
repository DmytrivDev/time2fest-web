/**
 * SPEC-15 W19 — send faults and logs (AC-14, NFR-7). A database-write fault (`chatFaults.dbWrite`) → `unavailable` with
 * `retryAfterMs` 5000, no row, no channel event, and the interval is given back. Everything logged while sending
 * (accepted, refused, faulted) carries no text, no nick and no subject id.
 */
import { randomBytes } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { chatFaults } from '../../src/chat/faults';
import { buildChatHarness, chatGuest, cleanSubjects, send, type ChatHarness } from './chat-support';

const run = randomBytes(3).toString('hex');
const started = new Date();
const made: string[] = [];
let c: ChatHarness;

beforeAll(async () => {
  c = await buildChatHarness();
}, 60_000);

afterEach(() => chatFaults.reset());

afterAll(async () => {
  chatFaults.reset();
  await cleanSubjects(c, made, started);
  await c.pool.end();
  await c.close();
});

describe('faults and logs (AC-14, NFR-7)', () => {
  it('AC-14: a database-write fault -> unavailable, retryAfterMs 5000, nothing stored or published', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'fault', made);
    await c.advance(3_000);
    const text = `fault text ${run}`;
    const events = c.published.length;
    chatFaults.apply({ dbWrite: true });
    const r = await send(c, p, { room: 'world', text });
    expect(r.status).toBe(503);
    expect(r.error).toEqual({ code: 'unavailable', retryAfterMs: 5_000 });
    expect(c.published.length).toBe(events);
    expect((await c.pool.query('SELECT 1 FROM chat_messages WHERE subject_id = $1', [p.subject])).rowCount).toBe(0);
    chatFaults.reset();
    // The failed write gave the interval back: a retry at the same moment goes through.
    const retry = await send(c, p, { room: 'world', text });
    expect(retry.status).toBe(200);
  });

  it('NFR-7: logs of accepted, refused and faulted sends carry no text, nick or subject id', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'logs', made);
    const from = c.logs.length;
    const texts = [`secret words ${run}`, `link https://example.com/${run}`, 'x'.repeat(201)];
    await c.advance(3_000);
    await send(c, p, { room: 'world', text: texts[0]! });
    await send(c, p, { room: 'world', text: texts[1]! });
    await send(c, p, { room: 'world', text: texts[2]! });
    await send(c, p, { room: 'country:ZZ', text: texts[0]! });
    await c.advance(3_000);
    chatFaults.apply({ dbWrite: true });
    await send(c, p, { room: 'world', text: texts[0]! });
    chatFaults.reset();
    const logged = JSON.stringify(c.logs.slice(from));
    expect(logged).toContain('chat-send-write-failed');
    for (const secret of [...texts, `secret words`, p.nick, p.subject]) expect(logged).not.toContain(secret);
  });
});

/**
 * SPEC-15 W23 — `GET /api/chat/rooms/:room/history` in process (AC-17, AC-18, AC-19, AC-40, AC-56). Seeded rows (250,
 * incl. hidden and deleted) → the 200 newest oldest-first, hidden rows absent for others, deleted rows without text,
 * current reaction counts; viewer fields only with a session; the channel event carries none; cache headers; the
 * 121st call in a minute is `rate_limited`; `channel` is the exact test-class name.
 */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isChannelPrefix } from '../../src/domain/realtime/channels';
import { chatHistoryRoute } from '../../src/endpoints/chatHistory';
import { chatOf } from '../../src/endpoints/deps';
import { rateLimitRegistry } from '../../src/registries/rateLimits';
import { routeRegistry } from '../../src/registries/routes';
import { CookieJar } from '../support/authClient';
import { buildChatHarness, chatGuest, cleanSubjects, eventsOf, send, type ChatHarness, type Person } from './chat-support';

const run = randomBytes(3).toString('hex');
const started = new Date();
const made: string[] = [];
let c: ChatHarness;

interface Msg {
  id: string;
  createdAt: number;
  text?: string;
  deleted?: boolean;
  moderation: string;
  author?: { isMine?: boolean };
  reactions?: Record<string, { count: number; mine?: boolean }>;
}
interface History {
  messages: Msg[];
  viewerAuthorId?: string;
  channel: string;
  slowModeSeconds?: number;
}

const path = (room: string, limit?: number) => `/api/chat/rooms/${encodeURIComponent(room)}/history${limit === undefined ? '' : `?limit=${limit}`}`;

async function history(p: { jar: CookieJar; ip?: string } | null, room: string, limit?: number) {
  const res = await c.h.call(path(room, limit), { ...(p ? { jar: p.jar } : {}), ...(p?.ip ? { ip: p.ip } : {}) });
  const text = await res.text();
  return { res, text, body: JSON.parse(text) as { ok: boolean; value: History; error?: { code: string } } };
}

beforeAll(async () => {
  c = await buildChatHarness();
}, 60_000);

afterAll(async () => {
  await cleanSubjects(c, made, started);
  await c.pool.query('DELETE FROM chat_reactions WHERE message_id LIKE $1', [`${run}%`]);
  await c.pool.query('DELETE FROM chat_messages WHERE id LIKE $1', [`${run}%`]);
  await c.pool.end();
  await c.close();
});

describe('registries (AC-40)', () => {
  it('history route (not edge-public, public when anonymous) and its rate row', () => {
    expect(routeRegistry).toContain(chatHistoryRoute);
    expect(chatHistoryRoute).toMatchObject({ method: 'GET', path: '/api/chat/rooms/:room/history', publicWhenAnonymous: true, rateLimit: 'chat-history' });
    expect(chatHistoryRoute.public).toBeUndefined();
    expect(chatHistoryRoute.subject).toBeUndefined();
    expect(rateLimitRegistry.find((r) => r.key === 'chat-history')).toMatchObject({ limit: 120, windowMs: 60_000, keys: ['device'], onStoreDown: 'memory' });
  });
});

describe('history (AC-17, AC-18, AC-19, AC-56)', () => {
  let author: Person;
  let reader: Person;
  const room = 'country:IT';
  const T = Date.parse('2026-12-31T18:00:00Z');
  const idOf = (i: number) => `${run}-h-${String(i).padStart(3, '0')}`;

  beforeAll(async () => {
    author = await chatGuest(c, 'hist', made);
    reader = await chatGuest(c, 'read', made);
    const chat = chatOf(c.h.deps);
    const db = await chat.db();
    // 250 rows of the author: every 10th hidden, every 7th deleted.
    for (let i = 0; i < 250; i += 1) {
      await chat.messages.insert(db, {
        id: idOf(i),
        room,
        kind: 'regular',
        createdAt: T + i * 1_000,
        subjectId: author.subject,
        authorId: null,
        nick: null,
        flagCode: null,
        badges: [],
        lang: null,
        text: `seed ${i}`,
        replyTo: null,
        replyToSubject: null,
        system: null,
        moderation: i % 10 === 0 ? 'hidden' : 'ok',
      });
      if (i % 7 === 0) await chat.messages.markDeleted(db, idOf(i), author.subject, T + i * 1_000 + 1);
    }
    // Reactions on the newest visible row: reader and author set `heart`, author also `clap`.
    await chat.reactions.add(db, { messageId: idOf(249), subjectId: reader.subject, reaction: 'heart', createdAt: T });
    await chat.reactions.add(db, { messageId: idOf(249), subjectId: author.subject, reaction: 'heart', createdAt: T });
    await chat.reactions.add(db, { messageId: idOf(249), subjectId: author.subject, reaction: 'clap', createdAt: T });
  }, 120_000);

  it('AC-17: the 200 newest visible to others, oldest first; hidden absent, deleted without text, counts current', { timeout: 30_000 }, async () => {
    const { res, body } = await history(reader, room);
    expect(res.status).toBe(200);
    const msgs = body.value.messages;
    expect(msgs).toHaveLength(200);
    for (let i = 1; i < msgs.length; i += 1) expect(msgs[i - 1]!.createdAt).toBeLessThan(msgs[i]!.createdAt);
    expect(msgs.at(-1)?.id).toBe(idOf(249));
    expect(msgs.some((m) => m.moderation === 'hidden')).toBe(false);
    const visible = Array.from({ length: 250 }, (_, i) => i).filter((i) => i % 10 !== 0);
    expect(msgs.map((m) => m.id)).toEqual(visible.slice(-200).map(idOf));
    const del = msgs.find((m) => m.id === idOf(245));
    expect(del).toMatchObject({ deleted: true });
    expect(del && 'text' in del).toBe(false);
    expect(msgs.find((m) => m.id === idOf(248))?.text).toBe('seed 248');
    expect(msgs.at(-1)?.reactions).toEqual({ heart: { count: 2, mine: true }, clap: { count: 1, mine: false } });
    // limit
    const ten = await history(reader, room, 10);
    expect(ten.body.value.messages.map((m) => m.id)).toEqual(visible.slice(-10).map(idOf));
    expect((await history(reader, room, 201)).res.status).toBe(400);
  });

  it("AC-17: the author's own hidden rows are in the author's history", { timeout: 30_000 }, async () => {
    const { body } = await history(author, room);
    expect(body.value.messages).toHaveLength(200);
    expect(body.value.messages.at(-10)?.id).toBe(idOf(240));
    expect(body.value.messages.at(-10)?.moderation).toBe('hidden');
  });

  it('AC-18: with a session -> isMine, mine, viewerAuthorId; the channel event carries no viewer fields', { timeout: 30_000 }, async () => {
    await c.advance(3_000);
    const sent = await send(c, author, { room: 'world', text: 'mine in history' });
    expect(sent.status).toBe(200);
    const id = sent.value!.id;
    expect((await c.h.call('/api/chat/react', { body: { room: 'world', messageId: id, reaction: 'glasses', on: true }, jar: author.jar, ip: author.ip })).status).toBe(200);
    const own = (await history(author, 'world')).body.value;
    const mine = own.messages.find((m) => m.id === id);
    expect(mine?.author?.isMine).toBe(true);
    expect(mine?.reactions).toEqual({ glasses: { count: 1, mine: true } });
    expect(own.viewerAuthorId).toBe((sent.value!.author as { id: string }).id);
    const theirs = (await history(reader, 'world')).body.value;
    expect(theirs.messages.find((m) => m.id === id)).toMatchObject({ author: { isMine: false }, reactions: { glasses: { count: 1, mine: false } } });
    expect(theirs.viewerAuthorId).not.toBe(own.viewerAuthorId);
    // The broadcast of the message and of its aggregated update.
    await chatOf(c.h.deps).flushNow();
    const events = eventsOf(c, id);
    expect(events.length).toBeGreaterThanOrEqual(2);
    for (const e of events) {
      expect(JSON.stringify(e.envelope)).not.toContain('isMine');
      expect(JSON.stringify(e.envelope)).not.toContain('"mine"');
    }
    // Without a session: no viewer fields at all.
    const anon = (await history(null, 'world')).body.value;
    expect(anon.viewerAuthorId).toBeUndefined();
    const plain = anon.messages.find((m) => m.id === id);
    expect(plain?.author && 'isMine' in plain.author).toBe(false);
    expect(plain?.reactions).toEqual({ glasses: { count: 1 } });
  });

  it('AC-19: without a session public, max-age=2, the same bytes, no cookie; with a session private, no-store', { timeout: 30_000 }, async () => {
    const a = await history(null, room);
    const b = await history(null, room);
    expect(a.res.headers.get('cache-control')).toBe('public, max-age=2');
    expect(a.res.headers.get('set-cookie')).toBeNull();
    expect(b.text).toBe(a.text);
    // A forged session cookie is anonymous too.
    const forged = new CookieJar();
    forged.set('__Secure-t2f.session_token', 'forged.value');
    const f = await history({ jar: forged }, room);
    expect(f.res.headers.get('cache-control')).toBe('public, max-age=2');
    expect(f.text).toBe(a.text);
    expect(a.res.headers.get('vary') ?? '').toMatch(/(^|,\s*)Cookie(\s*,|$)/i);
    // A request with a session never gets the public answer.
    for (let i = 0; i < 3; i++) {
      const s = await history(reader, room);
      expect(s.res.headers.get('cache-control')).toBe('private, no-store');
      expect(s.res.headers.get('cache-control') ?? '').not.toMatch(/public/i);
      expect(s.res.headers.get('vary') ?? '').toMatch(/(^|,\s*)Cookie(\s*,|$)/i);
      expect(s.body.value.viewerAuthorId).toBeTruthy();
      expect(s.text).not.toBe(a.text);
    }
  });

  it('AC-56: channel is the exact test-class name of the room', { timeout: 30_000 }, async () => {
    const prefix = c.h.deps.realtime?.prefix ?? '';
    expect(prefix).not.toBe('');
    expect(isChannelPrefix(prefix)).toBe(true);
    expect((await history(null, 'country:UA')).body.value.channel).toBe(`chat:${prefix}country.UA`);
    expect((await history(null, 'world')).body.value.channel).toBe(`chat:${prefix}world`);
    const bad = await history(null, 'country:ZZ');
    expect(bad.res.status).toBe(400);
  });

  it('P14b: slowModeSeconds comes from the room settings (absent when off), for anonymous and session readers', { timeout: 30_000 }, async () => {
    const chat = chatOf(c.h.deps);
    const db = await chat.db();
    const slowRoom = 'country:DE';
    const p = await chatGuest(c, 'slow', made);
    try {
      expect((await history(null, slowRoom)).body.value.slowModeSeconds).toBeUndefined();
      await chat.settings.setSlow(db, slowRoom, 15, c.now());
      expect((await history(p, slowRoom)).body.value.slowModeSeconds).toBe(15);
      expect((await history(null, slowRoom, 5)).body.value.slowModeSeconds).toBe(15);
      expect((await history(null, 'country:FR', 5)).body.value.slowModeSeconds).toBeUndefined();
      await chat.settings.setSlow(db, slowRoom, 0, c.now());
      expect((await history(p, slowRoom)).body.value.slowModeSeconds).toBeUndefined();
    } finally {
      await c.pool.query('DELETE FROM chat_room_settings WHERE room = $1', [slowRoom]);
    }
  });

  it('AC-40: the 121st history call in a minute from one device -> rate_limited', { timeout: 60_000 }, async () => {
    const p = await chatGuest(c, 'rate', made);
    for (let i = 0; i < 120; i += 1) {
      const { res } = await history(p, 'country:FR', 1);
      expect(res.status, `call ${i + 1}`).toBe(200);
    }
    const { res, body } = await history(p, 'country:FR', 1);
    expect(res.status).toBe(429);
    expect(body.error?.code).toBe('rate_limited');
  });
});

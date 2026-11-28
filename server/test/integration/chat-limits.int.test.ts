/**
 * SPEC-15 W16 — chat send limits (AC-6, AC-7, AC-8) over this slot's Postgres (rights pool) and its Redis.
 * Time is a test clock passed as `now` (NFR-8): 5 rooms ok, the 6th `room-forbidden`, a used room still ok, the 6th ok
 * after 10 min 1 s; slow mode from `chat_room_settings` (set through the store, no door) with `retryAfterMs` to the end of
 * the interval; the 2 s interval for a guest and an account, and the same with a Redis-down fast store (memory fallback).
 */
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMemoryStore } from '../../src/adapters/redis';
import { rightsDbOfPool } from '../../src/auth/pool';
import { createChatLimits, type ChatLimits } from '../../src/chat/limits';
import { createSqlMessageStore, createSqlRoomSettingsStore } from '../../src/chat/store';
import { CHAT_CONFIG_DEFAULTS } from '../../src/domain/chat/config';
import { decideSend } from '../../src/domain/chat/sendDecision';
import { DependencyUnavailable, type FastStore } from '../../src/ports';
import type { RightsDb } from '../../src/rights/ports';
import { ownRedis } from './helpers';

const tag = `cl${randomBytes(3).toString('hex')}`;
const redis = ownRedis();
const settings = createSqlRoomSettingsStore();
const messages = createSqlMessageStore();
const T0 = Date.parse('2026-12-31T20:00:00Z');
let pool: pg.Pool;
let db: RightsDb;
let n = 0;
const subject = (label: string) => `${tag}-${label}-${(n += 1)}`;

/** A fast store whose every call fails, as Redis down. */
const down: FastStore = new Proxy({} as FastStore, {
  get: () => () => Promise.reject(new DependencyUnavailable('redis')),
});

function limitsWith(fast: FastStore, memory: FastStore = createMemoryStore({ now: () => Date.now() })): ChatLimits {
  return createChatLimits({ fast: () => fast, memory, settings, messages: createSqlMessageStore(), config: CHAT_CONFIG_DEFAULTS });
}

beforeAll(() => {
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 4 });
  db = rightsDbOfPool(pool);
});
afterAll(async () => {
  await pool.query(`DELETE FROM chat_messages WHERE id LIKE $1`, [`${tag}%`]);
  await pool.end();
  await redis.deleteByPrefix('chat:rooms:');
  await redis.deleteByPrefix('chat:int:');
  await redis.close();
});

async function roomWindowCase(limits: ChatLimits) {
  const s = subject('rooms');
  const rooms = ['world', 'country:UA', 'country:PL', 'country:DE', 'country:FR'];
  let t = T0;
  for (const room of rooms) {
    expect(await limits.roomAllowed(s, room, t)).toBe(true);
    await limits.recordRoom(s, room, t);
    t += 1_000;
  }
  expect(await limits.roomAllowed(s, 'country:IT', t)).toBe(false);
  expect(await limits.roomAllowed(s, 'world', t)).toBe(true);
  // The first room was used at T0: 10 min 1 s later it left the window, so the 6th is free.
  expect(await limits.roomAllowed(s, 'country:IT', T0 + 600_000 + 1_000)).toBe(true);
}

describe('room window (AC-6)', () => {
  it('5 rooms ok, the 6th refused, a used room ok, the 6th ok after 10 min 1 s', async () => {
    await roomWindowCase(limitsWith(redis));
  });

  it('the same with Redis down (memory store of the node)', async () => {
    await roomWindowCase(limitsWith(down));
  });

  it('the refusal is room-forbidden through the decision', async () => {
    const limits = limitsWith(redis);
    const s = subject('decide');
    for (const [i, room] of ['world', 'country:UA', 'country:PL', 'country:DE', 'country:FR'].entries()) await limits.recordRoom(s, room, T0 + i);
    const allowed = await limits.roomAllowed(s, 'country:IT', T0 + 10);
    expect(decideSend({ chatOpen: true, banned: false, roomAllowed: allowed, text: 'hi', nick: 'Tester', slowSeconds: 0, now: T0 + 10 })).toEqual({
      code: 'forbidden',
      reason: 'room-forbidden',
    });
  });
});

describe('slow mode (AC-7)', () => {
  it('room seconds from chat_room_settings; second send 5 s later -> slow-mode, retryAfterMs ~10000', async () => {
    const limits = limitsWith(redis);
    const room = `country:${tag.slice(2, 4).toUpperCase()}`;
    const s = subject('slow');
    expect(await limits.slow(db, room, s)).toEqual({ slowSeconds: 0, lastSentInRoomAt: null });
    await settings.setSlow(db, room, 15, T0);
    expect(await limits.slow(db, room, s)).toEqual({ slowSeconds: 15, lastSentInRoomAt: null });
    await messages.insert(db, {
      id: `${tag}-m1`,
      room,
      kind: 'regular',
      createdAt: T0,
      subjectId: s,
      authorId: null,
      nick: 'Tester',
      flagCode: 'UA',
      badges: [],
      lang: 'en',
      text: 'hi',
      replyTo: null,
      replyToSubject: null,
      system: null,
      moderation: 'ok',
    });
    const slow = await limits.slow(db, room, s);
    expect(slow).toEqual({ slowSeconds: 15, lastSentInRoomAt: T0 });
    const now = T0 + 5_000;
    expect(decideSend({ chatOpen: true, banned: false, roomAllowed: true, text: 'hi', nick: 'Tester', ...slow, now })).toEqual({
      code: 'rate_limited',
      reason: 'slow-mode',
      retryAfterMs: 10_000,
    });
    // Another subject has not written there yet.
    expect((await limits.slow(db, room, subject('other'))).lastSentInRoomAt).toBeNull();
    await settings.setSlow(db, room, 0, T0);
    expect(await limits.slow(db, room, s)).toEqual({ slowSeconds: 0, lastSentInRoomAt: null });
    await pool.query('DELETE FROM chat_room_settings WHERE room = $1', [room]);
  });
});

async function intervalCase(limits: ChatLimits) {
  for (const kind of ['guest', 'account']) {
    const s = subject(kind);
    expect(await limits.claimInterval(s, T0)).toEqual({ ok: true });
    expect(await limits.claimInterval(s, T0 + 1_000)).toEqual({ ok: false, retryAfterMs: 1_000 });
    expect(await limits.claimInterval(s, T0 + 2_000)).toEqual({ ok: true });
    // A released claim (the send did not happen) frees the interval.
    await limits.releaseInterval(s, T0 + 2_000);
    expect(await limits.claimInterval(s, T0 + 2_500)).toEqual({ ok: true });
  }
}

describe('per-subject interval (AC-8)', () => {
  it('guest and account: two sends 1 s apart -> wait 1000 ms; 2 s apart -> ok', async () => {
    await intervalCase(limitsWith(redis));
  });

  it('the same limit with Redis down, in the node memory', async () => {
    await intervalCase(limitsWith(down));
  });
});

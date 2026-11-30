/**
 * SPEC-16 W23 — effective slow mode (AC-20 … AC-23, EC-11) through the real send route, this slot's Postgres and Redis.
 * Seams (chat-support): the AI state for the chat (`setAiFallback`), the verdict fake, recorded channel events, frozen
 * server clock. The 1 s ticker is driven by hand: `chatOf(deps).slowMode.tick(now)` (one pass = one ticker second).
 * - fallback → 10 s in `world` and `country:UA` (send refused with `slow-mode`), one event per room; recovery → 0 on
 *   the next pass (≤ 3 s);
 * - a new author held in `world` during fallback is decided by the filter at once, no AI call (W22);
 * - spike 900/min → 5 s, back to 0 after 5 minutes below; spike + fallback → 10 (EC-11); manual 20 + fallback → 20;
 * - every change of the effective value → exactly one `slow-mode` event, no event without a change.
 */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { spikeCountKey } from '../../src/chat/slowMode';
import { SPIKE_OFF_MS } from '../../src/domain/chat/slowMode';
import { chatOf } from '../../src/endpoints/deps';
import { buildChatHarness, chatGuest, cleanSubjects, send, type ChatHarness, type Person } from './chat-support';

const run = randomBytes(3).toString('hex');
const started = new Date();
const made: string[] = [];
let c: ChatHarness;
let seeded = 0;
const chat = () => chatOf(c.h.deps);

/** `slow-mode` events per room (`world`, `country:XX`) recorded so far. */
const slowEvents = (room: string) =>
  c.published
    .filter((e) => (e.envelope.data as { type?: string } | undefined)?.type === 'slow-mode')
    .filter((e) => (e.classKey === 'chat:world' ? 'world' : `country:${e.key}`) === room)
    .map((e) => (e.envelope.data as { seconds: number }).seconds);

/** One ticker pass one second later. */
async function pass(): Promise<void> {
  const now = await c.advance(1_000);
  await chat().slowMode.tick(now);
  await chat().publisher.settled();
}

async function trusted(label: string): Promise<Person> {
  const p = await chatGuest(c, label, made);
  for (let i = 0; i < 3; i += 1) {
    seeded += 1;
    await c.pool.query(
      `INSERT INTO chat_messages (id, room, kind, created_at, subject_id, author_id, nick, flag_code, badges, lang, text, moderation)
       VALUES ($1, 'country:PL', 'regular', $2, $3, NULL, $4, 'PL', '{}', 'en', 'seed', 'ok')`,
      [`${run}-seed-${seeded}`, c.now() - 600_000 - seeded, p.subject, p.nick],
    );
  }
  return p;
}

let manualBefore: Map<string, number>;

beforeAll(async () => {
  c = await buildChatHarness();
  c.setChatModeration({ holdNewAuthorsRooms: ['world'], newAuthorMessages: 3, fallbackSlowSeconds: 10, spikePerMinute: 600, spikeSlowSeconds: 5 });
  manualBefore = await chat().settings.all(await chat().db());
  await c.pool.query(`DELETE FROM chat_room_settings WHERE room IN ('world', 'country:UA', 'country:PL', 'country:DE')`);
}, 60_000);

beforeEach(async () => {
  c.setAiFallback(false);
  c.setVerdict('allow');
  await c.redis.deleteByPrefix('chat:slow:');
  await c.redis.deleteByPrefix('chat:spike:');
  // A clean start: every followed room settles at 0 with no event.
  await c.advance(SPIKE_OFF_MS + 60_000);
  await pass();
  c.published.length = 0;
});

afterAll(async () => {
  c.setAiFallback(false);
  await c.pool.query(`DELETE FROM chat_room_settings WHERE room IN ('world', 'country:UA', 'country:PL', 'country:DE')`);
  for (const [room, seconds] of manualBefore) if (['world', 'country:UA', 'country:PL', 'country:DE'].includes(room)) await chat().settings.setSlow(await chat().db(), room, seconds, c.now());
  await cleanSubjects(c, made, started);
  await c.pool.query('DELETE FROM chat_messages WHERE id LIKE $1', [`${run}%`]);
  await c.redis.deleteByPrefix('chat:slow:');
  await c.redis.deleteByPrefix('chat:spike:');
  await c.pool.end();
  await c.close();
});

describe('fallback slow mode (AC-20, AC-21)', () => {
  it('fallback → 10 s in world and country:UA, one event each; recovery → 0 on the next pass', { timeout: 60_000 }, async () => {
    const p = await trusted('fb');
    await c.advance(3_000);
    expect((await send(c, p, { room: 'country:UA', text: `${run} before` })).value?.moderation).toBe('ok');
    c.setAiFallback(true);
    await c.advance(3_000);
    // Send already applies the effective value (no ticker needed): 3 s after the last send, 10 s slow mode.
    const refused = await send(c, p, { room: 'country:UA', text: `${run} too soon` });
    expect(refused.error).toMatchObject({ code: 'rate_limited', reason: 'slow-mode' });
    expect(refused.error?.retryAfterMs).toBeGreaterThan(6_000);
    expect(refused.error?.retryAfterMs).toBeLessThanOrEqual(7_000);
    await pass();
    expect(slowEvents('world')).toEqual([10]);
    expect(slowEvents('country:UA')).toEqual([10]);
    // The history tells a reader who opens the room now.
    const hist = await c.h.call(`/api/chat/rooms/${encodeURIComponent('country:UA')}/history`, {});
    expect(((await hist.json()) as { value: { slowModeSeconds?: number } }).value.slowModeSeconds).toBe(10);
    await pass();
    expect(slowEvents('world')).toEqual([10]);
    // AC-21: recovery is published on the next pass (≤ 3 s).
    c.setAiFallback(false);
    await pass();
    expect(slowEvents('world')).toEqual([10, 0]);
    expect(slowEvents('country:UA')).toEqual([10, 0]);
    await c.advance(2_000);
    expect((await send(c, p, { room: 'country:UA', text: `${run} after` })).value?.moderation).toBe('ok');
  });

  it('W22: a new author in world during fallback is decided by the filter at once, no AI call', { timeout: 30_000 }, async () => {
    c.setAiFallback(true);
    const p = await chatGuest(c, 'fbnew', made);
    await c.advance(3_000);
    const text = `${run} hello from a new author`;
    const r = await send(c, p, { room: 'world', text });
    expect(r.value?.moderation).toBe('held');
    await chat().hold.settled();
    const row = (await c.pool.query('SELECT moderation, decided_at FROM chat_messages WHERE id = $1', [r.value!.id])).rows[0] as Record<string, unknown>;
    expect(row.moderation).toBe('ok');
    expect(row.decided_at).not.toBeNull();
    expect(c.verdicts.some((v) => v.text === text)).toBe(false);
  });
});

describe('spike and combinations (AC-22, AC-23, EC-11)', () => {
  /** `perSecond` counted sends into `room` for each of the 60 seconds before now. */
  async function burst(room: string, perSecond: number): Promise<void> {
    const sec = Math.floor(c.now() / 1000);
    await chat().slowMode.recordSend(room, c.now());
    for (let s = 1; s <= 60; s += 1) for (let i = 0; i < perSecond; i += 1) await c.redis.incrWindow(spikeCountKey(room, sec - s), 180_000);
  }

  it('900/min → 5 s, still on after 4 min below, off after 5 min; one event per change', { timeout: 120_000 }, async () => {
    await burst('country:PL', 15);
    await pass();
    expect(slowEvents('country:PL')).toEqual([5]);
    expect(await chat().slowMode.effective(await chat().db(), 'country:PL')).toBe(5);
    await c.advance(4 * 60_000);
    await pass();
    expect(slowEvents('country:PL')).toEqual([5]);
    await c.advance(60_000);
    await pass();
    expect(slowEvents('country:PL')).toEqual([5, 0]);
    expect(slowEvents('world')).toEqual([]);
  });

  it('spike + fallback → 10, then fallback ends → 5 (EC-11); manual 20 + fallback → 20', { timeout: 120_000 }, async () => {
    await burst('country:DE', 12);
    await pass();
    expect(slowEvents('country:DE')).toEqual([5]);
    c.setAiFallback(true);
    await pass();
    expect(slowEvents('country:DE')).toEqual([5, 10]);
    c.setAiFallback(false);
    await pass();
    expect(slowEvents('country:DE')).toEqual([5, 10, 5]);
    await chat().settings.setSlow(await chat().db(), 'country:DE', 20, c.now());
    c.setAiFallback(true);
    await pass();
    await pass();
    expect(slowEvents('country:DE')).toEqual([5, 10, 5, 20]);
    expect(await chat().slowMode.effective(await chat().db(), 'country:DE')).toBe(20);
    c.setAiFallback(false);
    await chat().settings.setSlow(await chat().db(), 'country:DE', 0, c.now());
  });
});

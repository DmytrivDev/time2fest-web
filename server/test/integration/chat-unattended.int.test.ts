/**
 * SPEC-16 W23 — the chat under the unattended mode (AC-43 … AC-45, EC-12) through the real send route, this slot's
 * Postgres and Redis. The mode itself is never written here (its on/off logic is outside the wave, [А8]): the stored
 * state is only read, and transitions arrive as `unattended.changed` events handed to the production subscriber row
 * (`createChatUnattendedSubscriber`) with versions above anything stored. The verdict fake scores every text 0.4 and
 * applies the thresholds the chat passes (day pair 0.5/0.8 when none).
 * - boot: the chat reads the stored state; with the mode on, the ticker's first pass applies the night rules (AC-45);
 * - on → `world` ≥ 15 s (event + send refusal), a new author in `country:UA` held, 0.4 → review (held + queue item);
 * - owner manual 30 s in `world` during the mode survives the mode going off; 0.4 → allow after off (AC-44).
 */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startChatSlowTicker } from '../../src/container';
import { SPIKE_OFF_MS } from '../../src/domain/chat/slowMode';
import { chatOf, unattendedDepsOf } from '../../src/endpoints/deps';
import type { ModerationDeps } from '../../src/endpoints/types';
import { createChatUnattendedSubscriber } from '../../src/registries/subscribers';
import { readUnattended, UNATTENDED_CHANGED_TOPIC } from '../../src/unattended/service';
import { buildChatHarness, chatGuest, cleanSubjects, send, type ChatHarness, type Person } from './chat-support';

const run = randomBytes(3).toString('hex');
const started = new Date();
const made: string[] = [];
const ROOMS = ['world', 'country:UA', 'country:PL'];
const SCORE = 0.4;
let c: ChatHarness;
let seeded = 0;
let version = 1_000_000_000;
let verdictBefore: ModerationDeps['verdict'];
let manualBefore: Map<string, number>;
const chat = () => chatOf(c.h.deps);
const sub = () => createChatUnattendedSubscriber(async () => c.h.deps);

const slowEvents = (room: string) =>
  c.published
    .filter((e) => (e.envelope.data as { type?: string } | undefined)?.type === 'slow-mode')
    .filter((e) => (e.classKey === 'chat:world' ? 'world' : `country:${e.key}`) === room)
    .map((e) => (e.envelope.data as { seconds: number }).seconds);

async function pass(): Promise<void> {
  const now = await c.advance(1_000);
  await chat().slowMode.tick(now);
  await chat().publisher.settled();
}

/** One `unattended.changed` delivered to the chat's subscriber row. */
async function changed(on: boolean): Promise<void> {
  version += 1;
  await sub().handle({ id: String(version), topic: UNATTENDED_CHANGED_TOPIC, version, payload: { on, cause: 'manual', at: new Date(c.now()).toISOString(), version }, committedAt: c.now() });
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

const row = async (id: string) => (await c.pool.query('SELECT moderation FROM chat_messages WHERE id = $1', [id])).rows[0] as { moderation: string };
const queued = async (id: string) => (await c.pool.query('SELECT kind FROM chat_queue WHERE message_id = $1', [id])).rows[0] as { kind: string } | undefined;

beforeAll(async () => {
  c = await buildChatHarness();
  c.setChatModeration({ holdNewAuthorsRooms: ['world'], newAuthorMessages: 3, unattendedWorldSlowSeconds: 15 });
  c.setAiFallback(false);
  const mod = c.h.deps.moderation!;
  verdictBefore = mod.verdict;
  mod.verdict = {
    async verdict(input) {
      c.verdicts.push({ kind: input.kind, text: input.text });
      const review = input.thresholds?.review ?? 0.5;
      const block = input.thresholds?.block ?? 0.8;
      return { outcome: SCORE >= block ? 'block' : SCORE >= review ? 'review' : 'allow', source: 'primary' };
    },
    recheck: async () => ({ outcome: 'allow', source: 'primary' }),
  };
  manualBefore = await chat().settings.all(await chat().db());
  await c.pool.query('DELETE FROM chat_room_settings WHERE room = ANY($1::text[])', [ROOMS]);
  await c.redis.deleteByPrefix('chat:slow:');
  await c.redis.deleteByPrefix('chat:spike:');
  await c.advance(SPIKE_OFF_MS + 60_000);
}, 60_000);

afterAll(async () => {
  c.h.deps.moderation!.verdict = verdictBefore;
  await c.pool.query('DELETE FROM chat_room_settings WHERE room = ANY($1::text[])', [ROOMS]);
  for (const [room, seconds] of manualBefore) if (ROOMS.includes(room)) await chat().settings.setSlow(await chat().db(), room, seconds, c.now());
  await cleanSubjects(c, made, started);
  await c.pool.query('DELETE FROM chat_messages WHERE id LIKE $1', [`${run}%`]);
  await c.redis.deleteByPrefix('chat:slow:');
  await c.redis.deleteByPrefix('chat:spike:');
  await c.pool.end();
  await c.close();
});

describe('boot (AC-45)', () => {
  it('the chat reads the stored mode', async () => {
    const stored = await readUnattended(unattendedDepsOf(c.h.deps).store);
    await chat().mode.refresh();
    expect(chat().mode.unattended()).toBe(stored.state.on);
  });

  it('stored mode on → the ticker’s first pass applies the night rules', { timeout: 30_000 }, async () => {
    version += 1;
    chat().mode.apply({ on: false, version });
    chat().mode.setSource(async () => ({ on: true, version }));
    await pass(); // settle at "off" whatever the real stored state gave
    c.published.length = 0;
    await c.advance(1_000);
    const ticker = startChatSlowTicker(c.h.deps, 3_600_000);
    await ticker.stop();
    await chat().publisher.settled();
    expect(chat().mode.unattended()).toBe(true);
    expect(slowEvents('world')).toEqual([15]);
    await changed(false);
    await pass();
    expect(slowEvents('world')).toEqual([15, 0]);
  });
});

describe('on / off (AC-43, AC-44, EC-12)', () => {
  it('on → world 15 s, new author held in country:UA, 0.4 passes the mark 40 and not 70; manual 30 s survives off', { timeout: 60_000 }, async () => {
    c.published.length = 0;
    await changed(true);
    expect(chat().mode.unattended()).toBe(true);
    // AC-43: the next pass (≤ 3 s) publishes the night slow mode of world; nothing for a country room.
    await pass();
    expect(slowEvents('world')).toEqual([15]);
    expect(slowEvents('country:UA')).toEqual([]);

    // EC-12: manual 0 in world, the night 15 s holds (send refused 3 s after the last one).
    const t = await trusted('ua1');
    await c.advance(3_000);
    expect((await send(c, t, { room: 'world', text: `${run} night 1` })).value?.moderation).toBe('ok'); // 0.4 passes the mark
    await c.advance(3_000);
    const refused = await send(c, t, { room: 'world', text: `${run} night 2` });
    expect(refused.error).toMatchObject({ code: 'rate_limited', reason: 'slow-mode' });
    expect(refused.error?.retryAfterMs).toBeGreaterThan(11_000);

    // A trusted author's 0.4 in a country room passes: the mark is the same by night (owner, 2026-12-29).
    await c.advance(3_000);
    const rv = await send(c, t, { room: 'country:UA', text: `${run} night review` });
    expect(rv.value?.moderation).toBe('ok');

    // [А2]: a new author is held in country:UA too while the mode is on.
    const n = await chatGuest(c, 'ua2', made);
    await c.advance(3_000);
    const held = await send(c, n, { room: 'country:UA', text: `${run} night new` });
    expect(held.value?.moderation).toBe('held');
    // Its async verdict passes the mark: released without the owner.
    await chat().hold.settled();
    expect((await row(held.value!.id)).moderation).toBe('ok');

    // The owner raises the mark to 70: the same 0.4 is rejected at once, nothing goes to the owner queue.
    c.setChatModeration({ commentPassPercent: 70 });
    await c.advance(3_000);
    const strict = await send(c, t, { room: 'country:UA', text: `${run} night strict` });
    expect(strict.value?.moderation).toBe('hidden');
    expect(await queued(strict.value!.id)).toBeUndefined();
    c.setChatModeration({ commentPassPercent: 40 });

    // The owner sets 30 s in world during the mode.
    await chat().settings.setSlow(await chat().db(), 'world', 30, c.now());
    await pass();
    expect(slowEvents('world')).toEqual([15, 30]);

    // AC-44: off → the manual 30 s stays (no change of the effective value, no event); the stored row untouched.
    await changed(false);
    expect(chat().mode.unattended()).toBe(false);
    await pass();
    await pass();
    expect(slowEvents('world')).toEqual([15, 30]);
    expect((await chat().settings.get(await chat().db(), 'world'))?.slowSeconds).toBe(30);
    expect(await chat().slowMode.effective(await chat().db(), 'world')).toBe(30);

    // By day the same; a new author in country:UA takes the verdict path again.
    await c.advance(3_000);
    const day = await send(c, t, { room: 'country:PL', text: `${run} day` });
    expect(day.value?.moderation).toBe('ok');
    const n2 = await chatGuest(c, 'ua3', made);
    await c.advance(3_000);
    const fresh = await send(c, n2, { room: 'country:UA', text: `${run} day new` });
    expect(fresh.value?.moderation).toBe('ok');
    expect((await row(fresh.value!.id)).moderation).toBe('ok');

    // Back to no slow mode in world: the owner's 0 → one event.
    await chat().settings.setSlow(await chat().db(), 'world', 0, c.now());
    await pass();
    expect(slowEvents('world')).toEqual([15, 30, 0]);
  });
});

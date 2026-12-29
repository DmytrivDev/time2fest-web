/**
 * SPEC-16 W18 — the hold pipeline in process (AC-5 … AC-10, AC-12 … AC-15, EC-1 … EC-3, AC-54 alarm). Seams
 * (chat-support): verdict fake with a wait (AI latency / hung AI), chat moderation settings (`world` holds new authors
 * here), recorded channel events (room classes and the personal `user` class), frozen server clock.
 */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fallbackVerdict } from '@time2fest/rules/text/fallback';
import { createChatHold } from '../../src/chat/hold';
import { createSqlMessageStore } from '../../src/chat/store';
import { CHAT_REPLY_TOPIC } from '../../src/chat/events';
import { HOLD_FALLBACK_MS } from '../../src/domain/chat/hold';
import { chatOf } from '../../src/endpoints/deps';
import type { AlarmInput } from '../../src/ports';
import { buildChatHarness, chatGuest, cleanSubjects, eventsOf, send, type ChatHarness, type Person } from './chat-support';

const run = randomBytes(3).toString('hex');
const started = new Date();
const made: string[] = [];
let c: ChatHarness;
let seeded = 0;
const step = () => c.advance(3_000);
const chat = () => chatOf(c.h.deps);
const row = async (id: string) => (await c.pool.query('SELECT moderation, created_at, held_at, decided_at, deleted_at FROM chat_messages WHERE id = $1', [id])).rows[0] as Record<string, unknown>;
const queueItem = async (id: string) => (await c.pool.query('SELECT kind, state FROM chat_queue WHERE message_id = $1', [id])).rows[0] as Record<string, unknown> | undefined;
const roomEvents = (id: string) => eventsOf(c, id).filter((e) => e.classKey !== 'user');
const personal = (subject: string, id: string) => c.published.filter((e) => e.classKey === 'user' && e.key === subject && JSON.stringify(e.envelope).includes(id));
const history = async (room: string, p: Person | null) => {
  const res = await c.h.call(`/api/chat/rooms/${encodeURIComponent(room)}/history`, p ? { jar: p.jar, ip: p.ip } : {});
  expect(res.status).toBe(200);
  return ((await res.json()) as { value: { messages: { id: string; moderation: string; createdAt: number }[] } }).value.messages;
};
const settle = async () => {
  await chat().hold.settled();
  await chat().publisher.settled();
};

/** A gate the fake verdict waits on (AI latency under the test's control). */
function gate(): { wait: () => Promise<void>; open: () => void } {
  let open!: () => void;
  const p = new Promise<void>((r) => (open = r));
  return { wait: () => p, open };
}

/** A trusted author: 3 `ok` messages already stored ([А2]). */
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

beforeAll(async () => {
  c = await buildChatHarness();
  c.setChatModeration({ holdNewAuthorsRooms: ['world'], newAuthorMessages: 3 });
}, 60_000);

beforeEach(() => {
  c.setVerdict('allow');
  c.setVerdictWait(null);
});

afterAll(async () => {
  c.setVerdictWait(null);
  await cleanSubjects(c, made, started);
  await c.pool.query('DELETE FROM chat_messages WHERE id LIKE $1', [`${run}%`]);
  await c.pool.end();
  await c.close();
});

describe('two send paths (AC-5, AC-6)', () => {
  it('AC-6: a new author in world → held without waiting for an 800 ms verdict; release later (AC-7, AC-14)', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'newa', made);
    await step();
    c.setVerdictWait(() => new Promise((r) => setTimeout(r, 800)));
    const t = performance.now();
    const r = await send(c, p, { room: 'world', text: 'hello new' });
    const ms = performance.now() - t;
    expect(r.status).toBe(200);
    expect(r.value?.moderation).toBe('held');
    expect(ms).toBeLessThan(800);
    expect(await row(r.value!.id)).toMatchObject({ moderation: 'held', decided_at: null });
    expect(roomEvents(r.value!.id)).toHaveLength(0);
    const releasedAt = await c.advance(2_000);
    await settle();
    const stored = await row(r.value!.id);
    expect(stored).toMatchObject({ moderation: 'ok' });
    expect(Number(stored.created_at)).toBe(releasedAt);
    // AC-7: the room gets the message with the release time.
    const [ev] = roomEvents(r.value!.id);
    expect(ev?.classKey).toBe('chat:world');
    expect(JSON.stringify(ev?.envelope)).toContain(`"createdAt":${releasedAt}`);
    // AC-14: the author's personal channel gets the update with createdAt.
    const own = personal(p.subject, r.value!.id);
    expect(own).toHaveLength(1);
    expect(own[0]!.envelope.data).toEqual({ type: 'update', room: 'world', id: r.value!.id, patch: { moderation: 'ok', createdAt: releasedAt } });
  });

  it('AC-6: the same new author in country:UA gets the AC-5 path (verdict first)', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'newb', made);
    await step();
    const r = await send(c, p, { room: 'country:UA', text: 'hello ua' });
    expect(r.value?.moderation).toBe('ok');
    expect(c.verdicts.some((v) => v.text === 'hello ua')).toBe(true);
  });

  it('AC-5: a trusted author in world: allow → ok (published), block → hidden, review → held + queue item', { timeout: 30_000 }, async () => {
    const p = await trusted('trus');
    const out: Record<string, string> = {};
    for (const outcome of ['allow', 'block', 'review'] as const) {
      c.setVerdict(outcome);
      await step();
      const r = await send(c, p, { room: 'world', text: `trusted ${outcome}` });
      expect(r.status).toBe(200);
      out[outcome] = r.value!.id;
      expect(r.value?.moderation).toBe({ allow: 'ok', block: 'hidden', review: 'held' }[outcome]);
    }
    await settle();
    expect(roomEvents(out.allow!)).toHaveLength(1);
    expect(roomEvents(out.block!)).toHaveLength(0);
    expect(roomEvents(out.review!)).toHaveLength(0);
    expect(await queueItem(out.review!)).toEqual({ kind: 'held', state: 'open' });
    expect(await queueItem(out.block!)).toBeUndefined();
    // A review row waits for the owner: the 5 s fallback never decides it.
    await c.advance(HOLD_FALLBACK_MS + 1_000);
    await chat().hold.sweep(c.now());
    expect(await row(out.review!)).toMatchObject({ moderation: 'held', decided_at: null });
  });

  it('EC-1: a repeat of the same clientId returns the first held result', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'idem', made);
    await step();
    const g = gate();
    c.setVerdictWait(g.wait);
    const body = { clientId: `cid-${run}-idem`, room: 'world', text: 'once' };
    const a = await send(c, p, body);
    const b = await send(c, p, body);
    expect(a.value?.moderation).toBe('held');
    expect(b.value).toEqual(a.value);
    g.open();
    await settle();
  });
});

describe('async decisions (AC-8, AC-9, AC-10, EC-3)', () => {
  it('AC-8: block → hidden, no room event; personal update without createdAt', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'blk', made);
    await step();
    c.setVerdict('block');
    const r = await send(c, p, { room: 'world', text: 'bad words' });
    expect(r.value?.moderation).toBe('held');
    await settle();
    expect(await row(r.value!.id)).toMatchObject({ moderation: 'hidden' });
    expect(roomEvents(r.value!.id)).toHaveLength(0);
    const own = personal(p.subject, r.value!.id);
    expect(own.map((e) => e.envelope.data)).toEqual([{ type: 'update', room: 'world', id: r.value!.id, patch: { moderation: 'hidden' } }]);
    // AC-18 (owner decision 2026-12-29): the author keeps the rejected message, marked, after a reload too; nobody else
    // ever sees it.
    expect((await history('world', p)).find((m) => m.id === r.value!.id)?.moderation).toBe('hidden');
    const other = await chatGuest(c, 'blk2', made);
    expect((await history('world', other)).some((m) => m.id === r.value!.id)).toBe(false);
  });

  it('AC-9: review → stays held with a queue item kind held', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'rev', made);
    await step();
    c.setVerdict('review');
    const r = await send(c, p, { room: 'world', text: 'maybe' });
    await settle();
    expect(await row(r.value!.id)).toMatchObject({ moderation: 'held', decided_at: null });
    expect(await queueItem(r.value!.id)).toEqual({ kind: 'held', state: 'open' });
    expect(personal(p.subject, r.value!.id)).toHaveLength(0);
  });

  it('AC-10 + EC-3: AI slow → after 5 s the fallback decides; the late verdict is ignored', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'slow', made);
    await step();
    const g = gate();
    c.setVerdictWait(g.wait);
    c.setVerdict('block');
    const text = 'hello slow';
    const r = await send(c, p, { room: 'world', text });
    await c.advance(HOLD_FALLBACK_MS - 1);
    await chat().hold.sweep(c.now());
    expect(await row(r.value!.id)).toMatchObject({ moderation: 'held', decided_at: null });
    await c.advance(1);
    expect(await chat().hold.sweep(c.now())).toBeGreaterThanOrEqual(1);
    const expected = fallbackVerdict('message', text) === 'allow' ? 'ok' : 'hidden';
    expect(await row(r.value!.id)).toMatchObject({ moderation: expected });
    g.open();
    await settle();
    // The late `block` lost the conditional UPDATE: still the fallback's decision, one personal update.
    expect(await row(r.value!.id)).toMatchObject({ moderation: expected });
    expect(personal(p.subject, r.value!.id)).toHaveLength(1);
  });

  it('AC-10 restart: a fresh service over a 6 s old held row resolves it on its first sweep, one chat/hold-overdue', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'rst', made);
    const id = `${run}-restart`;
    const now = await step();
    await c.pool.query(
      `INSERT INTO chat_messages (id, room, kind, created_at, subject_id, author_id, nick, flag_code, badges, lang, text, moderation, held_at)
       VALUES ($1, 'world', 'regular', $2, $3, NULL, $4, 'PL', '{}', 'en', 'hello again', 'held', $2)`,
      [id, now - 6_000, p.subject, p.nick],
    );
    const alarms: AlarmInput[] = [];
    const ch = chat();
    const fresh = createChatHold({
      db: ch.db,
      holds: ch.holds,
      queue: ch.queue,
      publisher: ch.publisher,
      observers: ch.observers,
      observerCtx: ch.observerCtx,
      events: { internal: () => undefined, log: c.h.deps.log },
      verdict: () => new Promise(() => {}),
      fallback: (t) => fallbackVerdict('message', t),
      clock: { now: () => c.now() },
      alarm: { raise: (a) => void alarms.push(a) },
      log: c.h.deps.log,
    });
    expect(await fresh.sweep(c.now())).toBeGreaterThanOrEqual(1);
    expect((await row(id)).moderation).not.toBe('held');
    // Rows other runs left in the shared database may be swept too; this row raises exactly one alarm.
    expect(alarms.filter((a) => JSON.stringify(a).includes(id))).toEqual([{ level: 'log', source: 'chat', code: 'chat/hold-overdue', details: { id, ageMs: 6_000 } }]);
    // NFR-6: neither the alarm nor the logs carry the text or the subject.
    expect(JSON.stringify(alarms) + JSON.stringify(c.logs)).not.toContain(p.subject);
    expect(JSON.stringify(c.logs)).not.toContain('hello again');
  });
});

describe('order and visibility (AC-12, AC-13, AC-15)', () => {
  it('AC-15: A held at t0, B accepted at t0+1 s, A released at t0+2 s → history B, A', { timeout: 30_000 }, async () => {
    const a = await chatGuest(c, 'orda', made);
    const b = await trusted('ordb');
    await step();
    const g = gate();
    c.setVerdictWait(g.wait);
    const ra = await send(c, a, { room: 'world', text: 'first held' });
    await c.advance(1_000);
    c.setVerdictWait(null);
    const rb = await send(c, b, { room: 'world', text: 'second ok' });
    expect(rb.value?.moderation).toBe('ok');
    await c.advance(1_000);
    g.open();
    await settle();
    const ids = (await history('world', null)).map((m) => m.id).filter((id) => id === ra.value!.id || id === rb.value!.id);
    expect(ids).toEqual([rb.value!.id, ra.value!.id]);
    // The author's slow-mode pause runs from the send (`held_at`), not from the later release.
    const released = await row(ra.value!.id);
    expect(Number(released.created_at)).toBeGreaterThan(Number(released.held_at));
    expect(await createSqlMessageStore().lastSentAt(c.pool, 'world', a.subject)).toBe(Number(released.held_at));
  });

  it('AC-12: held is in the author history only; no reply event or observers until release', { timeout: 30_000 }, async () => {
    const author = await chatGuest(c, 'vis', made);
    const other = await trusted('oth');
    await step();
    const target = await send(c, other, { room: 'world', text: 'target' });
    await step();
    const g = gate();
    c.setVerdictWait(g.wait);
    const replies = () => c.internal.filter((e) => e.topic === CHAT_REPLY_TOPIC && JSON.stringify(e.payload).includes(target.value!.id));
    const r = await send(c, author, { room: 'world', text: 'my reply', replyToId: target.value!.id });
    expect(r.value?.moderation).toBe('held');
    expect((await history('world', author)).find((m) => m.id === r.value!.id)?.moderation).toBe('held');
    expect((await history('world', other)).some((m) => m.id === r.value!.id)).toBe(false);
    expect((await history('world', null)).some((m) => m.id === r.value!.id)).toBe(false);
    expect(replies()).toHaveLength(0);
    g.open();
    await settle();
    expect(replies()).toHaveLength(1);
  });

  it('AC-13: react / reply on held → not_found for the author and others; author remove → ok, no room event, queue item gone', { timeout: 30_000 }, async () => {
    const author = await trusted('rmv');
    const other = await chatGuest(c, 'rmo', made);
    await step();
    c.setVerdict('review');
    const r = await send(c, author, { room: 'world', text: 'in review' });
    expect(r.value?.moderation).toBe('held');
    c.setVerdict('allow');
    expect(await queueItem(r.value!.id)).toBeDefined();
    for (const p of [author, other]) {
      const react = await c.h.call('/api/chat/react', { body: { room: 'world', messageId: r.value!.id, reaction: 'heart', on: true }, jar: p.jar, ip: p.ip });
      expect(((await react.json()) as { error?: { code: string } }).error?.code).toBe('not_found');
    }
    await step();
    const reply = await send(c, author, { room: 'world', text: 'reply to held', replyToId: r.value!.id });
    expect(reply.error?.code).toBe('not_found');
    const del = await c.h.call(`/api/chat/messages/${encodeURIComponent(r.value!.id)}`, { method: 'DELETE', jar: author.jar, ip: author.ip });
    expect(del.status).toBe(200);
    await settle();
    expect(roomEvents(r.value!.id)).toHaveLength(0);
    expect(await queueItem(r.value!.id)).toBeUndefined();
    // EC-2: a decision after the remove loses.
    expect(await chat().hold.decide(r.value!.id, 'ok')).toBeNull();
  });

  it('EC-2: the author removes a held message while the verdict runs → the verdict is ignored, nothing published', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'ec2', made);
    await step();
    const g = gate();
    c.setVerdictWait(g.wait);
    const r = await send(c, p, { room: 'world', text: 'take back' });
    const del = await c.h.call(`/api/chat/messages/${encodeURIComponent(r.value!.id)}`, { method: 'DELETE', jar: p.jar, ip: p.ip });
    expect(del.status).toBe(200);
    g.open();
    await settle();
    expect(await row(r.value!.id)).toMatchObject({ moderation: 'held', decided_at: null });
    expect(roomEvents(r.value!.id)).toHaveLength(0);
    expect(personal(p.subject, r.value!.id)).toHaveLength(0);
  });
});

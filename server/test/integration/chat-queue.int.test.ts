/**
 * SPEC-16 W27 — the owner queue (AC-11, AC-19, AC-31, AC-32) through Payload's REST handler over the process deps
 * (this slot's rights pool), like `chat-announcement.int.test.ts`. Channel events are recorded by a fake publisher put
 * on the process deps; queue items and messages are seeded straight into Postgres:
 * - list: open + auto-hidden items, reporters desc then lastAt desc, AC-31 fields, no reporter or author ids; 403;
 * - hide of a shown message → hidden, room `update {moderation:'hidden'}` ≤ 1 s, history without it, journal row;
 *   repeat on the closed item → ok `changed:false`, no journal row;
 * - restore of a message hidden after it was shown → ok, `messages` with the original `createdAt`, `restored_at`;
 * - held review: restore → released (new `createdAt`, `messages`), hide → hidden without a room event, dismiss →
 *   closed with the message untouched;
 * - review timeout (+10 min) → hidden and item `auto-hidden`, still listed; restore → released.
 */
import config from '@payload-config';
import { randomBytes } from 'node:crypto';
import type { RealtimeEnvelope } from '@time2fest/contracts';
import type { Payload } from 'payload';
import { getPayload } from 'payload';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDeps } from '../../src/container';
import { DEFAULT_CHAT_MODERATION } from '../../src/domain/chat/moderationSettings';
import { chatOf } from '../../src/endpoints/deps';
import type { Deps } from '../../src/endpoints/types';
import type { PublishOptions } from '../../src/realtime/ports';
import { apiKeyHeader, makeAdmin, personMark, removeAdmins, rest, serviceMark, sessionCookie } from './payload-rest';

const OWNER = 'chat-queue-owner@example.com';
const CONTENT = 'chat-queue-content@example.com';
const PASSWORD = 'chat-queue-password-0001'; // check-secrets: allow test fake
const run = randomBytes(3).toString('hex');
type Row = Record<string, unknown> & { id: number };
type Json = { ok: boolean; value?: Record<string, unknown>; error?: { code: string } };
interface Item {
  messageId: string;
  room: string;
  text: string | null;
  nick: string | null;
  flagCode: string | null;
  kind: string;
  reporters: number;
  firstAt: number;
  lastAt: number;
  state: string;
}

let deps: Deps;
let payload: Payload;
let pool: pg.Pool;
let owner: Record<string, string>;
let content: Record<string, string>;
let seq = 0;
const published: { classKey: string; key: string | undefined; envelope: RealtimeEnvelope; at: number }[] = [];
let realtimeBefore: Deps['realtime'];
let settingsBefore: ReturnType<typeof chatOf>['moderationSettings'];

const chat = () => chatOf(deps);
const subjectOf = (id: string) => `subj-${run}-${id}`;
const maxJournalId = async () => Number(((await payload.find({ collection: 'audit-log', sort: '-id', limit: 1, overrideAccess: true, depth: 0 })).docs[0] as Row | undefined)?.id ?? 0);
const journalAfter = async (after: number) =>
  (await payload.find({ collection: 'audit-log', where: { id: { greater_than: after } }, sort: 'id', pagination: false, overrideAccess: true, depth: 0 })).docs as unknown as Row[];
const msg = async (id: string) => (await pool.query('SELECT moderation, created_at, decided_at FROM chat_messages WHERE id = $1', [id])).rows[0] as { moderation: string; created_at: string; decided_at: string | null };
const item = async (id: string) => (await pool.query('SELECT state, restored_at FROM chat_queue WHERE message_id = $1', [id])).rows[0] as { state: string; restored_at: string | null };
const events = (id: string) => published.filter((e) => e.classKey !== 'user' && JSON.stringify(e.envelope).includes(id));
const personal = (id: string) => published.filter((e) => e.classKey === 'user' && JSON.stringify(e.envelope).includes(id));
const act = (messageId: string, action: string, headers = owner) => rest('POST', '/chat/queue/action', { headers, body: { messageId, action } });
const list = async (): Promise<Item[]> => {
  const res = await rest('GET', '/chat/queue', { headers: owner });
  expect(res.status).toBe(200);
  return (((await res.json()) as Json).value?.items as Item[]).filter((i) => i.messageId.startsWith(run));
};
const settle = async () => {
  await chat().hold.settled();
  await chat().publisher.settled();
};

interface Seed {
  moderation: 'ok' | 'held' | 'hidden';
  shown: boolean;
  held: boolean;
  kind: 'report' | 'held';
  state?: 'open' | 'auto-hidden' | 'closed';
  reporters?: number;
  firstAt?: number;
  lastAt?: number;
  room?: string;
}

/** One message and its queue item; returns the message id. */
async function seed(s: Seed): Promise<{ id: string; createdAt: number }> {
  seq += 1;
  const id = `${run}-m${seq}`;
  const now = deps.clock.now();
  const createdAt = now - 120_000 - seq;
  await pool.query(
    `INSERT INTO chat_messages (id, room, kind, created_at, subject_id, author_id, nick, flag_code, badges, lang, text, moderation, published_at, held_at)
     VALUES ($1, $2, 'regular', $3, $4, NULL, $5, 'PL', '{}', 'en', $6, $7, $8, $9)`,
    [id, s.room ?? 'world', createdAt, subjectOf(id), `nick${seq}`, `text ${id}`, s.moderation, s.shown ? createdAt + 50 : null, s.held ? createdAt : null],
  );
  await pool.query(
    `INSERT INTO chat_queue (message_id, room, kind, state, reporters, first_at, last_at, restored_at) VALUES ($1, $2, $3, $4, $5, $6, $7, NULL)`,
    [id, s.room ?? 'world', s.kind, s.state ?? 'open', s.reporters ?? (s.kind === 'report' ? 1 : 0), s.firstAt ?? createdAt + 100, s.lastAt ?? createdAt + 100],
  );
  return { id, createdAt };
}

beforeAll(async () => {
  deps = getDeps();
  expect(deps.env.class).toBe('test');
  payload = await getPayload({ config });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 2 });
  await makeAdmin(payload, OWNER, PASSWORD, 'owner');
  owner = { cookie: await sessionCookie(payload, OWNER, PASSWORD), ...personMark() };
  const id = await makeAdmin(payload, CONTENT, PASSWORD, 'content-agent');
  const issued = await rest('POST', `/admins/${id}/issue-key`, { headers: owner });
  expect(issued.status).toBe(200);
  content = { ...apiKeyHeader(((await issued.json()) as { key: string }).key), ...serviceMark() };
  realtimeBefore = deps.realtime;
  (deps as { realtime: unknown }).realtime = {
    ...(deps.realtime ?? {}),
    publisher: {
      async publish(classKey: string, key: string | undefined, envelope: RealtimeEnvelope, opts?: PublishOptions) {
        published.push({ classKey, key, envelope, at: performance.now() });
        queueMicrotask(() => opts?.onSettled?.('ok'));
        return { status: 'queued' as const };
      },
    },
  };
  settingsBefore = chat().moderationSettings;
  chat().moderationSettings = { read: async () => ({ ...DEFAULT_CHAT_MODERATION, reviewHoldMinutes: 10 }) };
}, 120_000);

afterAll(async () => {
  if (deps) {
    (deps as { realtime: unknown }).realtime = realtimeBefore;
    if (settingsBefore) chat().moderationSettings = settingsBefore;
  }
  if (pool) {
    await pool.query('DELETE FROM chat_queue WHERE message_id LIKE $1', [`${run}%`]);
    await pool.query('DELETE FROM chat_messages WHERE id LIKE $1', [`${run}%`]);
    await pool.end();
  }
  if (payload) await removeAdmins(payload, [OWNER, CONTENT]);
}, 120_000);

describe('owner queue', { timeout: 120_000 }, () => {
  it('AC-31: open and auto-hidden items, reporters desc then lastAt desc, listed fields only, no subject ids; closed not listed', async () => {
    const base = deps.clock.now();
    const a = await seed({ moderation: 'ok', shown: true, held: false, kind: 'report', reporters: 2, lastAt: base - 10 });
    const b = await seed({ moderation: 'ok', shown: true, held: false, kind: 'report', reporters: 5, lastAt: base - 50 });
    const c = await seed({ moderation: 'ok', shown: true, held: false, kind: 'report', reporters: 2, lastAt: base - 5 });
    const h = await seed({ moderation: 'hidden', shown: false, held: true, kind: 'held', state: 'auto-hidden', lastAt: base - 1 });
    const closed = await seed({ moderation: 'ok', shown: true, held: false, kind: 'report', state: 'closed', reporters: 9 });
    const res = await rest('GET', '/chat/queue', { headers: owner });
    const body = await res.clone().text();
    const items = await list();
    const ids = items.map((i) => i.messageId);
    expect(ids.filter((x) => [a.id, b.id, c.id, h.id].includes(x))).toEqual([b.id, c.id, a.id, h.id]);
    expect(ids).not.toContain(closed.id);
    const one = items.find((i) => i.messageId === h.id)!;
    expect(Object.keys(one).sort()).toEqual(['firstAt', 'flagCode', 'kind', 'lastAt', 'messageId', 'nick', 'reporters', 'room', 'state', 'text']);
    expect(one).toMatchObject({ room: 'world', text: `text ${h.id}`, flagCode: 'PL', kind: 'held', state: 'auto-hidden', reporters: 0 });
    for (const x of [a, b, c, h]) expect(body).not.toContain(subjectOf(x.id));
    expect(body).not.toMatch(/subjectId|authorId|reporter"/);
  });

  it('AC-31, AC-32: no owner → 403 forbidden on list and action; unknown item → 404; bad body → 400', async () => {
    const s = await seed({ moderation: 'ok', shown: true, held: false, kind: 'report' });
    for (const headers of [personMark(), content]) {
      const g = await rest('GET', '/chat/queue', { headers });
      expect(g.status).toBe(403);
      expect(((await g.json()) as Json).error?.code).toBe('forbidden');
      expect((await act(s.id, 'hide', headers)).status).toBe(403);
    }
    expect((await msg(s.id)).moderation).toBe('ok');
    expect((await act(`${run}-nope`, 'hide')).status).toBe(404);
    expect((await act(s.id, 'ban')).status).toBe(400);
    expect((await rest('POST', '/chat/queue/action', { headers: owner, body: { messageId: s.id, action: 'hide', extra: 1 } })).status).toBe(400);
  });

  it('AC-32, AC-19: hide of a shown message → hidden, room update ≤ 1 s, gone from history, journal row; repeat → ok, unchanged', async () => {
    const s = await seed({ moderation: 'ok', shown: true, held: false, kind: 'report', reporters: 3 });
    const mark = await maxJournalId();
    const t = performance.now();
    const res = await act(s.id, 'hide');
    expect(res.status, await res.clone().text()).toBe(200);
    expect(((await res.json()) as Json).value).toMatchObject({ changed: true, state: 'closed', moderation: 'hidden' });
    await settle();
    expect((await msg(s.id)).moderation).toBe('hidden');
    expect((await item(s.id)).state).toBe('closed');
    const ev = events(s.id);
    expect(ev).toHaveLength(1);
    expect(ev[0]!.envelope).toMatchObject({ type: 'update', data: { type: 'update', id: s.id, patch: { moderation: 'hidden' } } });
    expect(ev[0]!.at - t).toBeLessThan(1_000);
    const hist = await chat().messages.visibleHistory(await chat().db(), 'world', 200, null);
    expect(hist.map((m) => m.id)).not.toContain(s.id);
    const rows = await journalAfter(mark);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'chat.queue.hide', actor: { kind: 'owner' }, target: { collection: 'chat_messages', ref: s.id }, before: { kind: 'report', state: 'open', moderation: 'ok' }, after: { action: 'hide' } });
    expect(JSON.stringify(rows[0])).not.toContain(`text ${s.id}`);
    const again = await act(s.id, 'restore');
    expect(again.status).toBe(200);
    expect(((await again.json()) as Json).value).toMatchObject({ changed: false, state: 'closed' });
    expect((await msg(s.id)).moderation).toBe('hidden');
    expect(await journalAfter(mark)).toHaveLength(1);
  });

  it('AC-32: restore of a message hidden after it was shown → ok, messages with the original createdAt, restored_at set', async () => {
    const s = await seed({ moderation: 'hidden', shown: true, held: false, kind: 'report', state: 'auto-hidden', reporters: 3 });
    const res = await act(s.id, 'restore');
    expect(res.status).toBe(200);
    await settle();
    expect(await msg(s.id)).toMatchObject({ moderation: 'ok', created_at: String(s.createdAt) });
    expect((await item(s.id)).state).toBe('closed');
    expect((await item(s.id)).restored_at).not.toBeNull();
    const ev = events(s.id);
    expect(ev).toHaveLength(1);
    expect(ev[0]!.envelope).toMatchObject({ type: 'messages', data: { messages: [{ id: s.id, createdAt: s.createdAt, moderation: 'ok' }] } });
  });

  it('S16-08: a state that moved after the journalled inspect changes nothing', async () => {
    const s = await seed({ moderation: 'ok', shown: true, held: false, kind: 'report', reporters: 1 });
    // The endpoint journalled `noop` (e.g. the item was closed), then the state moved: act must refuse.
    expect(await chat().ownerQueue.act(s.id, 'hide', 'noop')).toMatchObject({ ok: true, changed: false });
    expect((await msg(s.id)).moderation).toBe('ok');
    expect((await item(s.id)).state).toBe('open');
    expect(await chat().ownerQueue.act(s.id, 'hide', 'hide-shown')).toMatchObject({ ok: true, changed: true, moderation: 'hidden' });
  });

  it('AC-32, AC-7: held review — restore releases (new createdAt, messages); hide → hidden without a room event; dismiss → message untouched', async () => {
    const r = await seed({ moderation: 'held', shown: false, held: true, kind: 'held' });
    expect((await act(r.id, 'restore')).status).toBe(200);
    await settle();
    const released = await msg(r.id);
    expect(released.moderation).toBe('ok');
    expect(Number(released.created_at)).toBeGreaterThan(r.createdAt);
    expect(released.decided_at).not.toBeNull();
    expect(events(r.id).filter((e) => e.envelope.type === 'messages')).toHaveLength(1);
    expect(personal(r.id)).toHaveLength(1);

    const h = await seed({ moderation: 'held', shown: false, held: true, kind: 'held' });
    expect((await act(h.id, 'hide')).status).toBe(200);
    await settle();
    expect((await msg(h.id)).moderation).toBe('hidden');
    expect(events(h.id)).toHaveLength(0);
    expect(personal(h.id)).toHaveLength(1);
    expect((await item(h.id)).state).toBe('closed');

    const d = await seed({ moderation: 'held', shown: false, held: true, kind: 'held' });
    const mark = await maxJournalId();
    expect((await act(d.id, 'dismiss')).status).toBe(200);
    expect((await msg(d.id)).moderation).toBe('held');
    expect((await item(d.id)).state).toBe('closed');
    expect((await journalAfter(mark))[0]).toMatchObject({ action: 'chat.queue.dismiss', target: { ref: d.id } });
  });

  it('AC-11: review not handled for 10 min → hidden, item auto-hidden and still listed; restore → released', async () => {
    const now = deps.clock.now();
    const due = await seed({ moderation: 'held', shown: false, held: true, kind: 'held', firstAt: now - 10 * 60_000 - 1 });
    const fresh = await seed({ moderation: 'held', shown: false, held: true, kind: 'held', firstAt: now - 9 * 60_000 });
    expect(await chat().hold.reviewTimeouts(now)).toBeGreaterThanOrEqual(1);
    await settle();
    expect((await msg(due.id)).moderation).toBe('hidden');
    expect((await item(due.id)).state).toBe('auto-hidden');
    expect((await msg(fresh.id)).moderation).toBe('held');
    expect(events(due.id)).toHaveLength(0);
    expect((await list()).find((i) => i.messageId === due.id)).toMatchObject({ state: 'auto-hidden', kind: 'held' });
    // A second pass changes nothing (the gate: decided once).
    await chat().hold.reviewTimeouts(now + 1_000);
    expect((await item(due.id)).state).toBe('auto-hidden');

    expect((await act(due.id, 'restore')).status).toBe(200);
    await settle();
    const back = await msg(due.id);
    expect(back.moderation).toBe('ok');
    expect(Number(back.created_at)).toBeGreaterThan(due.createdAt);
    expect(events(due.id).filter((e) => e.envelope.type === 'messages')).toHaveLength(1);
    expect((await item(due.id)).state).toBe('closed');
  });
});

/**
 * SPEC-15 W29 — owner announcements (AC-35, AC-36, NFR-6) straight into Payload's REST handler like
 * `rights-bans-admin.int.test.ts`, over the process deps (this slot's rights pool, the shared Centrifugo):
 * - owner publishes `<b>x</b> https://a.b` → stored and published literally as `announcement {text}` in World only,
 *   no author, no flag; an anonymous subscriber of `chat:world` gets it within 3 s; one journal row;
 * - 500 characters of Cyrillic / CJK pass (4 KB body limit), 501 → 400 `validation`, blank → 400, nothing written;
 * - no owner (no session, `content-agent` key) → 403 `forbidden`, nothing written;
 * - remove → `deleted` on the channel, history shows `deleted: true`, one journal row; again → 404; a non-announcement
 *   id → 404 and the message untouched.
 */
import config from '@payload-config';
import type { Centrifuge, PublicationContext } from 'centrifuge';
import type { Payload } from 'payload';
import { getPayload } from 'payload';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDeps } from '../../src/container';
import { chatActionsOf } from '../../src/endpoints/chatServices';
import type { Deps } from '../../src/endpoints/types';
import { apiKeyHeader, makeAdmin, personMark, removeAdmins, rest, serviceMark, sessionCookie } from './payload-rest';
import { centrifugeClient, connectAndWait, describeRealtime, name } from './realtime-support';

const OWNER = 'chat-ann-owner@example.com';
const CONTENT = 'chat-ann-content@example.com';
const PASSWORD = 'chat-ann-password-0001'; // check-secrets: allow test fake
type Row = Record<string, unknown> & { id: number };
type Json = { ok: boolean; value?: Record<string, unknown>; error?: { code: string } };
interface MessageRow {
  id: string;
  room: string;
  kind: string;
  subject_id: string | null;
  nick: string | null;
  flag_code: string | null;
  text: string | null;
  system: { kind: string; text: string };
  deleted_at: string | null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(pred: () => boolean, ms: number): Promise<boolean> {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    if (pred()) return true;
    await sleep(20);
  }
  return pred();
}

let deps: Deps;
let payload: Payload;
let pool: pg.Pool;
let owner: Record<string, string>;
let content: Record<string, string>;
const made: string[] = [];

const post = (path: string, body: unknown, headers = owner) => rest('POST', path, { headers, body });
const maxJournalId = async () => Number(((await payload.find({ collection: 'audit-log', sort: '-id', limit: 1, overrideAccess: true, depth: 0 })).docs[0] as Row | undefined)?.id ?? 0);
const journalAfter = async (after: number) =>
  (await payload.find({ collection: 'audit-log', where: { id: { greater_than: after } }, sort: 'id', pagination: false, overrideAccess: true, depth: 0 })).docs as unknown as Row[];
const rowOf = async (id: string) =>
  (await pool.query<MessageRow>(`SELECT id, room, kind, subject_id, nick, flag_code, text, system, deleted_at FROM chat_messages WHERE id = $1`, [id])).rows[0];
const announcementCount = async () => Number((await pool.query<{ n: string }>(`SELECT count(*) AS n FROM chat_messages WHERE system->>'kind' = 'announcement'`)).rows[0]?.n);

async function publish(text: string): Promise<{ id: string; text: string }> {
  const res = await post('/chat/announcements', { text });
  expect(res.status, await res.clone().text()).toBe(200);
  const a = ((await res.json()) as Json).value?.announcement as { id: string; text: string };
  made.push(a.id);
  return a;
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
}, 120_000);

afterAll(async () => {
  if (pool) {
    await pool.query('DELETE FROM chat_messages WHERE id = ANY($1::text[])', [made]);
    await pool.end();
  }
  if (payload) await removeAdmins(payload, [OWNER, CONTENT]);
}, 120_000);

describe('owner announcements', { timeout: 120_000 }, () => {
  it('AC-35, NFR-6: owner publishes → World only, plain text stored literally, no author or flag, one journal row', async () => {
    const mark = await maxJournalId();
    const text = '<b>x</b> https://a.b';
    const a = await publish(text);
    expect(a.id).toMatch(/^ann:[0-9a-f-]{36}$/);
    expect(a.text).toBe(text);
    expect(await rowOf(a.id)).toMatchObject({ room: 'world', kind: 'system', subject_id: null, nick: null, flag_code: null, text: null, system: { kind: 'announcement', text }, deleted_at: null });
    const rows = await journalAfter(mark);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'chat.announcement.publish', actor: { kind: 'owner' }, target: { collection: 'chat_messages', ref: a.id }, after: { room: 'world', text } });
    const list = await rest('GET', '/chat/announcements', { headers: owner });
    expect(list.status).toBe(200);
    const listed = (((await list.json()) as Json).value?.announcements as { id: string; text: string; deletedAt: number | null }[]).find((x) => x.id === a.id);
    expect(listed).toMatchObject({ text, deletedAt: null });
  });

  it('AC-35: 500 characters of Cyrillic and CJK pass; 501 characters and a blank text → 400 validation, nothing written', async () => {
    await publish('ї'.repeat(500));
    await publish('新'.repeat(500));
    const before = await announcementCount();
    const mark = await maxJournalId();
    for (const text of ['a'.repeat(501), '', '   ']) {
      const res = await post('/chat/announcements', { text });
      expect(res.status).toBe(400);
      expect(((await res.json()) as Json).error?.code).toBe('validation');
    }
    expect((await post('/chat/announcements', { text: 'x', room: 'country:UA' })).status).toBe(400);
    expect(await announcementCount()).toBe(before);
    expect(await journalAfter(mark)).toHaveLength(0);
  });

  it('AC-35: no owner → 403 forbidden, nothing written', async () => {
    const before = await announcementCount();
    for (const headers of [personMark(), content]) {
      const res = await post('/chat/announcements', { text: 'not mine' }, headers);
      expect(res.status).toBe(403);
      expect(((await res.json()) as Json).error?.code).toBe('forbidden');
      expect((await rest('GET', '/chat/announcements', { headers })).status).toBe(403);
      expect((await post('/chat/announcements/remove', { id: made[0] }, headers)).status).toBe(403);
    }
    expect(await announcementCount()).toBe(before);
    expect((await rowOf(made[0] as string))?.deleted_at).toBeNull();
  });

  it('AC-36: remove → deleted, history shows deleted: true, one journal row; again → 404; a non-announcement id → 404', async () => {
    const a = await publish('Прибрати мене');
    const mark = await maxJournalId();
    const res = await post('/chat/announcements/remove', { id: a.id });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(Number((await rowOf(a.id))?.deleted_at)).toBeGreaterThan(0);
    const history = await chatActionsOf(deps).history({ room: 'world', limit: 200 });
    expect(history.ok).toBe(true);
    const wire = history.ok ? history.value.messages.find((m) => m.id === a.id) : undefined;
    expect(wire).toMatchObject({ id: a.id, deleted: true });
    const rows = await journalAfter(mark);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'chat.announcement.remove', actor: { kind: 'owner' }, target: { collection: 'chat_messages', ref: a.id } });
    expect((await post('/chat/announcements/remove', { id: a.id })).status).toBe(404);

    // A system message of another kind is never removed through this endpoint.
    const other = `tp:ann-test-${Date.now()}:1:world`;
    made.push(other);
    await pool.query(
      `INSERT INTO chat_messages (id, room, kind, created_at, system, moderation) VALUES ($1, 'world', 'system', $2, $3::jsonb, 'ok')`,
      [other, Date.now(), JSON.stringify({ kind: 'time-pending', eventId: 'evt_x' })],
    );
    expect((await post('/chat/announcements/remove', { id: other })).status).toBe(404);
    expect((await rowOf(other))?.deleted_at).toBeNull();
    expect(await journalAfter(mark)).toHaveLength(1);
  });
});

describeRealtime('owner announcements on the World channel', () => {
  const clients: Centrifuge[] = [];
  afterAll(() => {
    for (const c of clients) c.disconnect();
  });

  async function subscriber(channel: string): Promise<{ at: number; data: unknown }[]> {
    const client = centrifugeClient(null);
    clients.push(client);
    expect(await connectAndWait(client)).toBe('connected');
    const got: { at: number; data: unknown }[] = [];
    const sub = client.newSubscription(channel);
    sub.on('publication', (ctx: PublicationContext) => got.push({ at: performance.now(), data: ctx.data }));
    const subscribed = new Promise<void>((resolve) => sub.once('subscribed', () => resolve()));
    sub.subscribe();
    await subscribed;
    return got;
  }
  const typed = <T extends { data: unknown }>(got: T[], type: string, id: string): T | undefined =>
    got.find((g) => JSON.stringify(g.data).includes(`"type":"${type}"`) && JSON.stringify(g.data).includes(id));

  it('AC-35, AC-36: a World subscriber gets the announcement within 3 s and then its `deleted`', { timeout: 60_000 }, async () => {
    const world = await subscriber(name('chat:world'));
    const ua = await subscriber(name('chat:country', 'UA'));
    const t0 = performance.now();
    const a = await publish('Time2Fest вітає всіх!');
    expect(await waitFor(() => typed(world, 'messages', a.id) !== undefined, 3_000)).toBe(true);
    const seen = typed(world, 'messages', a.id)!;
    console.log(`[AC-35] announcement delivery ms ${Math.round(seen.at - t0)}`);
    expect(seen.at - t0).toBeLessThanOrEqual(3_000);
    const msg = JSON.stringify(seen.data);
    expect(msg).toContain('"kind":"announcement"');
    expect(msg).not.toContain('"author"');
    expect(await post('/chat/announcements/remove', { id: a.id }).then((r) => r.status)).toBe(200);
    expect(await waitFor(() => typed(world, 'deleted', a.id) !== undefined, 3_000)).toBe(true);
    // World only: nothing of it in a country room.
    expect(ua.some((g) => JSON.stringify(g.data).includes(a.id))).toBe(false);
  });
});

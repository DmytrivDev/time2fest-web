/**
 * SPEC-16 W27 — owner slow mode and moderation settings (AC-24, AC-25) through Payload's REST handler over the process
 * deps, like `chat-announcement.int.test.ts`:
 * - `POST /cms-api/chat/slow {room, seconds 0..300}` → stored with a journal row; the next slow-mode pass publishes the
 *   new value; out of range / unknown room → 400; no owner → 403;
 * - `GET|POST /cms-api/chat/settings` → one journal row per changed key, the services' source sees each value ≤ 10 s;
 *   every field out of range → 400 `validation`, nothing written;
 * - `POST /cms-api/globals/moderation-settings/save` takes the unattended thresholds pair (CAP-MOD, [А12]).
 */
import config from '@payload-config';
import type { RealtimeEnvelope } from '@time2fest/contracts';
import type { Payload } from 'payload';
import { getPayload } from 'payload';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CHAT_SETTINGS_CACHE_MS, createPayloadChatModerationSettings } from '../../src/adapters/payloadChatModerationSettings';
import { getDeps } from '../../src/container';
import { DEFAULT_CHAT_MODERATION, type ChatModerationSettings } from '../../src/domain/chat/moderationSettings';
import { chatOf } from '../../src/endpoints/deps';
import type { Deps } from '../../src/endpoints/types';
import type { PublishOptions } from '../../src/realtime/ports';
import { apiKeyHeader, makeAdmin, personMark, removeAdmins, rest, serviceMark, sessionCookie } from './payload-rest';

const OWNER = 'chat-settings-owner@example.com';
const CONTENT = 'chat-settings-content@example.com';
const PASSWORD = 'chat-settings-password-0001'; // check-secrets: allow test fake
const ROOM = 'country:IT';
type Row = Record<string, unknown> & { id: number };
type Json = { ok: boolean; value?: Record<string, unknown>; error?: { code: string; fields?: string[] } };

let deps: Deps;
let payload: Payload;
let pool: pg.Pool;
let owner: Record<string, string>;
let content: Record<string, string>;
let realtimeBefore: Deps['realtime'];
let slowBefore: { slow_seconds: number; updated_at: string } | undefined;
let chatSettingsBefore: ChatModerationSettings;
let modBefore: Record<string, number>;
const published: { classKey: string; key: string | undefined; envelope: RealtimeEnvelope }[] = [];

const post = (path: string, body: unknown, headers = owner) => rest('POST', path, { headers, body });
const maxJournalId = async () => Number(((await payload.find({ collection: 'audit-log', sort: '-id', limit: 1, overrideAccess: true, depth: 0 })).docs[0] as Row | undefined)?.id ?? 0);
const journalAfter = async (after: number) =>
  (await payload.find({ collection: 'audit-log', where: { id: { greater_than: after } }, sort: 'id', pagination: false, overrideAccess: true, depth: 0 })).docs as unknown as Row[];
const getSettings = async (): Promise<{ settings: ChatModerationSettings; version: number }> => {
  const res = await rest('GET', '/chat/settings', { headers: owner });
  expect(res.status).toBe(200);
  return ((await res.json()) as Json).value as { settings: ChatModerationSettings; version: number };
};
const slowRow = async () => (await pool.query('SELECT slow_seconds FROM chat_room_settings WHERE room = $1', [ROOM])).rows[0] as { slow_seconds: number } | undefined;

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
        published.push({ classKey, key, envelope });
        queueMicrotask(() => opts?.onSettled?.('ok'));
        return { status: 'queued' as const };
      },
    },
  };
  slowBefore = (await pool.query('SELECT slow_seconds, updated_at FROM chat_room_settings WHERE room = $1', [ROOM])).rows[0];
  chatSettingsBefore = (await getSettings()).settings;
  const m = (await payload.findGlobal({ slug: 'moderation-settings' as never, depth: 0, overrideAccess: true })) as unknown as Record<string, number>;
  modBefore = m;
}, 120_000);

afterAll(async () => {
  if (deps) (deps as { realtime: unknown }).realtime = realtimeBefore;
  if (payload && owner && chatSettingsBefore) {
    await post('/chat/settings', chatSettingsBefore);
    await post('/globals/moderation-settings/save', {
      review: modBefore.reviewThreshold,
      block: modBefore.blockThreshold,
      nightCeilingUsd: modBefore.nightCeilingUsd,
      monthCeilingUsd: modBefore.monthCeilingUsd,
      unattendedReview: modBefore.unattendedReviewThreshold ?? 0.35,
      unattendedBlock: modBefore.unattendedBlockThreshold ?? 0.65,
    });
  }
  if (pool) {
    if (slowBefore === undefined) await pool.query('DELETE FROM chat_room_settings WHERE room = $1', [ROOM]);
    else await pool.query('UPDATE chat_room_settings SET slow_seconds = $2, updated_at = $3 WHERE room = $1', [ROOM, slowBefore.slow_seconds, slowBefore.updated_at]);
    await pool.end();
  }
  if (payload) await removeAdmins(payload, [OWNER, CONTENT]);
}, 120_000);

describe('owner slow mode (AC-24)', { timeout: 120_000 }, () => {
  it('AC-24: 0..300 stored with a journal row; the next slow-mode pass publishes the value in the room', async () => {
    const mark = await maxJournalId();
    const res = await post('/chat/slow', { room: ROOM, seconds: 300 });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(((await res.json()) as Json).value).toEqual({ room: ROOM, seconds: 300 });
    expect((await slowRow())?.slow_seconds).toBe(300);
    const rows = await journalAfter(mark);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'chat.room.slow', actor: { kind: 'owner' }, target: { collection: 'chat_room_settings', ref: ROOM }, after: { slowSeconds: 300 } });
    const chat = chatOf(deps);
    expect(await chat.slowMode.effective(await chat.db(), ROOM)).toBe(300);
    await chat.slowMode.tick(deps.clock.now());
    await chat.publisher.settled();
    const ev = published.filter((e) => e.classKey === 'chat:country' && e.key === 'IT' && e.envelope.type === 'slow-mode');
    expect(ev.at(-1)?.envelope.data).toEqual({ type: 'slow-mode', seconds: 300 });
    expect((await post('/chat/slow', { room: ROOM, seconds: 0 })).status).toBe(200);
    expect((await slowRow())?.slow_seconds).toBe(0);
  });

  it('AC-24: out of range or unknown room → 400 validation; no owner → 403 forbidden; nothing written', async () => {
    const mark = await maxJournalId();
    for (const body of [{ room: ROOM, seconds: 301 }, { room: ROOM, seconds: -1 }, { room: ROOM, seconds: 1.5 }, { room: 'moon', seconds: 5 }, { room: ROOM }, { room: ROOM, seconds: 5, x: 1 }]) {
      const res = await post('/chat/slow', body);
      expect(res.status).toBe(400);
      expect(((await res.json()) as Json).error?.code).toBe('validation');
    }
    for (const headers of [personMark(), content]) {
      const res = await post('/chat/slow', { room: ROOM, seconds: 30 }, headers);
      expect(res.status).toBe(403);
      expect(((await res.json()) as Json).error?.code).toBe('forbidden');
      expect((await rest('GET', '/chat/settings', { headers })).status).toBe(403);
      expect((await post('/chat/settings', { reviewHoldMinutes: 5 }, headers)).status).toBe(403);
    }
    expect((await slowRow())?.slow_seconds).toBe(0);
    expect(await journalAfter(mark)).toHaveLength(0);
  });
});

describe('owner chat moderation settings (AC-25)', { timeout: 120_000 }, () => {
  it('AC-25: one journal row per changed key; the services source sees each value within 10 s', async () => {
    const t = { at: deps.clock.now() };
    const source = createPayloadChatModerationSettings({ payload: async () => payload, clock: { now: () => t.at } });
    await source.read(); // cached now
    const next = {
      newAuthorMessages: 5,
      holdNewAuthorsRooms: ['world', 'country:UA'],
      reviewHoldMinutes: 20,
      fallbackSlowSeconds: 12,
      spikePerMinute: 700,
      spikeSlowSeconds: 7,
      reportLimit: 11,
      reportWindowMinutes: 15,
      nightReportHide: 4,
      unattendedWorldSlowSeconds: 20,
      commentPassPercent: 60,
      quietPassPercent: 45,
    };
    const base = await getSettings();
    const changedKeys = (Object.keys(next) as (keyof typeof next)[]).filter((k) => JSON.stringify(base.settings[k]) !== JSON.stringify(next[k]));
    const mark = await maxJournalId();
    const res = await post('/chat/settings', next);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(((await res.json()) as Json).value).toMatchObject({ settings: next, version: base.version + 1 });
    const rows = await journalAfter(mark);
    expect(rows.map((r) => (r.target as { ref: string }).ref).sort()).toEqual([...changedKeys].sort());
    for (const r of rows) expect(r).toMatchObject({ action: 'chat.moderation-settings', actor: { kind: 'owner' }, target: { collection: 'chat-moderation-settings' } });
    expect(rows.find((r) => (r.target as { ref: string }).ref === 'reviewHoldMinutes')).toMatchObject({ after: { reviewHoldMinutes: 20 } });
    expect((await getSettings()).settings).toEqual(next);
    t.at += CHAT_SETTINGS_CACHE_MS;
    expect(await source.read()).toEqual(next);
    // The same values again: no change, no journal row, version kept.
    const mark2 = await maxJournalId();
    const same = await post('/chat/settings', { reviewHoldMinutes: 20 });
    expect(((await same.json()) as Json).value).toMatchObject({ version: base.version + 1 });
    expect(await journalAfter(mark2)).toHaveLength(0);
  });

  it('AC-25: every field out of range → 400 validation, nothing written', async () => {
    const before = await getSettings();
    const mark = await maxJournalId();
    const bad: Record<string, unknown>[] = [
      { newAuthorMessages: 0 },
      { newAuthorMessages: 21 },
      { reviewHoldMinutes: 121 },
      { fallbackSlowSeconds: 301 },
      { spikePerMinute: 49 },
      { spikeSlowSeconds: -1 },
      { reportLimit: 101 },
      { reportWindowMinutes: 0 },
      { nightReportHide: 21 },
      { unattendedWorldSlowSeconds: 301 },
      { commentPassPercent: 101 },
      { quietPassPercent: 101 },
      { holdNewAuthorsRooms: ['moon'] },
      { holdNewAuthorsRooms: 'world' },
      { reviewHoldMinutes: 2.5 },
      { unknown: 1 },
    ];
    for (const body of bad) {
      const res = await post('/chat/settings', body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(((await res.json()) as Json).error?.code).toBe('validation');
    }
    expect(await getSettings()).toEqual(before);
    expect(await journalAfter(mark)).toHaveLength(0);
    expect(DEFAULT_CHAT_MODERATION.reviewHoldMinutes).toBe(10);
  });

  it('AC-25, [А12]: the moderation settings save takes the unattended pair; an unordered pair or half a pair → 400', async () => {
    const good = { review: 0.5, block: 0.8, nightCeilingUsd: 100, monthCeilingUsd: 200 };
    const res = await post('/globals/moderation-settings/save', { ...good, unattendedReview: 0.3, unattendedBlock: 0.6 });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(((await res.json()) as Json).value).toMatchObject({ unattendedReviewThreshold: 0.3, unattendedBlockThreshold: 0.6 });
    // Without the pair the stored pair is kept.
    const keep = await post('/globals/moderation-settings/save', good);
    expect(((await keep.json()) as Json).value).toMatchObject({ unattendedReviewThreshold: 0.3, unattendedBlockThreshold: 0.6 });
    const unordered = await post('/globals/moderation-settings/save', { ...good, unattendedReview: 0.7, unattendedBlock: 0.6 });
    expect(unordered.status).toBe(400);
    expect(((await unordered.json()) as Json).error).toMatchObject({ code: 'validation', fields: ['unattendedReview'] });
    expect((await post('/globals/moderation-settings/save', { ...good, unattendedReview: 0.3 })).status).toBe(400);
    expect((await post('/globals/moderation-settings/save', { ...good, unattendedReview: 0.3, unattendedBlock: 1.2 })).status).toBe(400);
  });
});

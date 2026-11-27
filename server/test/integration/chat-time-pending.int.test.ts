/**
 * SPEC-15 W31 — «час уточнюється» (AC-37, AC-38, EC-8, EC-9) against the real Postgres: corrections are saved by the
 * owner through `POST /cms-api/event-patches/save` (the real `corrections/service.ts`, shared test clock frozen at the
 * correction time); the committed `event-patch.changed` rows are read from the outbox and handed to the
 * `chat-time-pending` subscriber whose ports are the production ones (system-message interface over this slot's
 * rights pool, event bases from the Payload correction reader). Two own events in Germany (`DE`) in a zone of the run:
 * e1 (main) and e2. Assertions read `chat_messages` (a process-side delivery of the same event would use the same ids).
 * - correction at m − 30 min → `time-pending` in `country:DE` and `world` with ids `tp:<event>:<version>:<room>`;
 *   a replay of the same event → nothing more; a second correction (EC-8) → two more;
 * - no message: moment unchanged, correction more than 2 h before the earlier moment, the new moment already passed,
 *   the event hidden by the correction (EC-9).
 */
import type { Payload } from 'payload';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPayloadCorrectionReader } from '../../src/adapters/payloadCorrections';
import { createTimePendingSubscriber, type TimePendingDeps } from '../../src/chat/timePending';
import { createTestClock } from '../../src/clock';
import { payloadOf } from '../../src/container';
import { EVENT_PATCH_CHANGED_TOPIC } from '../../src/corrections/service';
import { chatSystemOf } from '../../src/endpoints/deps';
import type { Deps } from '../../src/endpoints/types';
import type { InternalEvent } from '../../src/events/ports';
import { subscriberRegistry } from '../../src/registries/subscribers';
import { IMPORT_CONTEXT, removeTinyCatalog } from './catalog-helpers';
import { testDeps } from './helpers';
import { makeAdmin, personMark, removeAdmins, rest, sessionCookie } from './payload-rest';

const OWNER = 'chat-tp-owner@example.com';
const PASSWORD = 'chat-tp-password-0001'; // check-secrets: allow test fake
const run = `ctp${Date.now()}`;
const MIN = 60_000;
const MIDNIGHT = '2026-12-31T23:00:00Z';
const M = Date.parse(MIDNIGHT);
const E1 = `e1-${run}`;
const E2 = `e2-${run}`;

type Row = Record<string, unknown> & { id: number };
type Body = { ok: boolean; value?: Record<string, unknown>; error?: { code: string; reason?: string } };

describe('chat «час уточнюється» subscriber', { timeout: 300_000 }, () => {
  let deps: Deps;
  let payload: Payload;
  let pool: pg.Pool;
  let owner: Record<string, string>;
  let sub: ReturnType<typeof createTimePendingSubscriber>;
  let now = M;

  const versionOf = async (id: string) =>
    Number(((await payload.find({ collection: 'event-patches', where: { eventId: { equals: id } }, overrideAccess: true, depth: 0 })).docs[0] as Row | undefined)?.version ?? 0);
  const maxOutbox = async () => Number(((await payload.find({ collection: 'internal-events', sort: '-id', limit: 1, overrideAccess: true, depth: 0 })).docs[0] as Row | undefined)?.id ?? 0);
  const outboxAfter = async (after: number): Promise<InternalEvent[]> =>
    (
      (
        await payload.find({
          collection: 'internal-events',
          where: { and: [{ id: { greater_than: after } }, { topic: { equals: EVENT_PATCH_CHANGED_TOPIC } }] },
          sort: 'id',
          pagination: false,
          overrideAccess: true,
          depth: 0,
        })
      ).docs as unknown as Row[]
    ).map((r) => ({ id: String(r.id), topic: String(r.topic), version: Number(r.version), payload: r.payload, committedAt: 0 }));
  const tpRows = async () =>
    (
      await pool.query<{ id: string; room: string; kind: string; system: { kind: string; eventId: string }; created_at: string; subject_id: string | null }>(
        `SELECT id, room, kind, system, created_at, subject_id FROM chat_messages WHERE id LIKE $1 ORDER BY id`,
        [`tp:%${run}%`],
      )
    ).rows;

  /** Saves one correction at `at` (shared clock frozen there) and delivers its outbox events to the subscriber; the delivered events. */
  async function correct(at: number, changes: Record<string, unknown>): Promise<InternalEvent[]> {
    const clock = createTestClock(deps.sharedClock!);
    await clock.set({ at, frozen: true });
    now = at;
    const mark = await maxOutbox();
    const expectedVersions = Object.fromEntries(await Promise.all(Object.keys(changes).map(async (id) => [id, await versionOf(id)])));
    const res = await rest('POST', '/event-patches/save', { headers: owner, body: { changes, expectedVersions, confirmWarnings: true } });
    const body = (await res.json()) as Body;
    expect(res.status, JSON.stringify(body)).toBe(200);
    const events = await outboxAfter(mark);
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) sub.handle(e);
    await sub.idle();
    return events;
  }

  beforeAll(async () => {
    deps = testDeps();
    payload = await payloadOf(deps)();
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 2 });
    await removeTinyCatalog(payload, run);
    const make = (collection: 'zones' | 'cities' | 'events', data: Record<string, unknown>) =>
      payload.create({ collection, data: data as never, overrideAccess: true, context: IMPORT_CONTEXT });
    const zone = `zone-${run}`;
    const city = `city-${run}`;
    await make('zones', { zoneId: zone, order: 9002, offsetMinutes: 60, midnightUtc: MIDNIGHT });
    await make('cities', { cityId: city, countryIso: 'DE', zoneId: zone, name: { uk: 'Тестове місто' } });
    await make('events', { eventId: E1, cityId: city, zoneId: zone, countryIso: 'DE', midnightUtc: MIDNIGHT, isMainCelebration: true });
    await make('events', { eventId: E2, cityId: city, zoneId: zone, countryIso: 'DE', midnightUtc: MIDNIGHT, isMainCelebration: false });
    await makeAdmin(payload, OWNER, PASSWORD, 'owner');
    owner = { cookie: await sessionCookie(payload, OWNER, PASSWORD), ...personMark() };
    const reader = createPayloadCorrectionReader(payloadOf(deps));
    const tpDeps: TimePendingDeps = {
      system: chatSystemOf(deps),
      now: () => now,
      log: deps.log,
      async eventOf(id) {
        const base = (await reader.allEvents()).find((b) => b.eventId === id);
        return base ? { countryIso: base.countryIso, moment: base.moment } : null;
      },
    };
    sub = createTimePendingSubscriber(async () => tpDeps);
  }, 120_000);

  afterAll(async () => {
    if (deps) await createTestClock(deps.sharedClock!).reset();
    if (payload) {
      await payload.delete({ collection: 'event-patches', where: { eventId: { like: run } }, overrideAccess: true, context: { t2fTrusted: true } });
      await removeTinyCatalog(payload, run);
      await removeAdmins(payload, [OWNER]);
    }
    if (pool) {
      await pool.query(`DELETE FROM chat_messages WHERE id LIKE $1`, [`tp:%${run}%`]);
      await pool.end();
    }
  }, 120_000);

  it('the subscriber registry has the row chat-time-pending on event-patch.changed', () => {
    const row = subscriberRegistry.find((s) => s.key === 'chat-time-pending');
    expect(row?.topic).toBe(EVENT_PATCH_CHANGED_TOPIC);
  });

  it('AC-37: a correction at m − 30 min → one message in country:DE and one in World; a replay adds nothing', async () => {
    const at = M - 30 * MIN;
    const events = await correct(at, { [E1]: { moment: M + 5 * MIN } });
    const version = Number((events[0]?.payload as { version: number }).version);
    const rows = await tpRows();
    expect(rows.map((r) => r.id)).toEqual([`tp:${E1}:${version}:country:DE`, `tp:${E1}:${version}:world`]);
    for (const r of rows) {
      expect(r).toMatchObject({ kind: 'system', subject_id: null, system: { kind: 'time-pending', eventId: E1 } });
      expect(Number(r.created_at)).toBe(at);
    }
    for (const e of events) sub.handle(e);
    await sub.idle();
    expect(await tpRows()).toHaveLength(2);
  });

  it('EC-8: a second correction → two more messages', async () => {
    await correct(M - 20 * MIN, { [E1]: { moment: M + 2 * MIN } });
    const rows = await tpRows();
    expect(rows).toHaveLength(4);
    expect(new Set(rows.map((r) => r.room))).toEqual(new Set(['country:DE', 'world']));
  });

  it('AC-38: the moment unchanged → no message', async () => {
    await correct(M - 15 * MIN, { [E1]: { restrained: { note: 'Тиша' } } });
    expect(await tpRows()).toHaveLength(4);
  });

  it('AC-38: more than 2 h before the earlier moment → no message', async () => {
    await correct(M - 3 * 60 * MIN, { [E2]: { moment: M + 10 * MIN } });
    expect(await tpRows()).toHaveLength(4);
  });

  it('AC-38: the new moment already passed → no message', async () => {
    await correct(M + 10 * MIN, { [E2]: { moment: M + 5 * MIN } });
    expect(await tpRows()).toHaveLength(4);
  });

  it('AC-38, EC-9: hidden by the correction → no message', async () => {
    await correct(M - 30 * MIN, { [E2]: { moment: M + 15 * MIN, hidden: true } });
    expect(await tpRows()).toHaveLength(4);
  });
});

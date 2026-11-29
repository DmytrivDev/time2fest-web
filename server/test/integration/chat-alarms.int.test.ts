/**
 * SPEC-15 W33 (AC-41; В6) — the three chat alarms in the TEST Telegram channel (`startTelegramFake`, never a live
 * chat) through the real ops outbox and sender:
 * - `chat/unavailable` (`page`) by its real trigger: the send service's per-node window sees > 5 % `unavailable`
 *   sends (failed writes) in one minute; `chat-closed` refusals never count;
 * - `chat/publish-failed` and `chat/system-refused` are `log` kinds: SPEC-13b AC-12 sends no message for a `log`
 *   raise (one `log-alarms` row; Telegram only in the morning digest). As the ops and presence suites do, the real
 *   trigger (a publish while the publish fault is on; a refused `toast` system kind) is proven by its `log-alarms`
 *   row, and the registry row is proven in the channel with a `page` raise of that exact kind.
 */
import { randomBytes } from 'node:crypto';
import type { Payload } from 'payload';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_SWITCHES } from '../../src/domain/site/switches';
import { chatFaults } from '../../src/chat/faults';
import type { ChatLimits } from '../../src/chat/limits';
import type { ChatMessageRow, NewChatMessage } from '../../src/chat/ports';
import { createChatSendService, UNAVAILABLE_MIN_SENDS, type ChatSendDeps } from '../../src/chat/service';
import type { ChatMessageStore } from '../../src/chat/store';
import { SystemKindRefused } from '../../src/chat/system';
import { payloadOf, startOpsTickerOf } from '../../src/container';
import { chatOf, chatSystemOf } from '../../src/endpoints/deps';
import type { Deps } from '../../src/endpoints/types';
import type { OpsRunner } from '../../src/ops/runner';
import type { RightsDb } from '../../src/rights/ports';
import { expectAlarmInTestChannel } from '../support/expectAlarmInTestChannel';
import { startTelegramFake, type FakeTelegramHandle } from '../support/fakeTelegram';
import { sleep } from './scheduler-support';
import { testDeps } from './helpers';

const run = randomBytes(3).toString('hex');
const T0 = Date.parse('2026-12-31T22:00:00Z');

describe('chat alarms in the test Telegram channel (AC-41)', () => {
  let fake: FakeTelegramHandle;
  let deps: Deps;
  let payload: Payload;
  let runner: OpsRunner | undefined;
  const started = new Date();

  const logRows = async (code: string) =>
    (
      await payload.find({
        collection: 'log-alarms',
        where: { and: [{ code: { equals: code } }, { createdAt: { greater_than_equal: started.toISOString() } }] },
        overrideAccess: true,
        depth: 0,
        limit: 50,
      })
    ).docs;
  async function expectLogRow(code: string): Promise<void> {
    const end = Date.now() + 10_000;
    let rows = await logRows(code);
    while (rows.length === 0 && Date.now() < end) {
      await sleep(250);
      rows = await logRows(code);
    }
    expect(rows.length, `log-alarms row of ${code}`).toBeGreaterThan(0);
    expect(rows[0]).toMatchObject({ source: 'chat', code });
  }
  const pageRaise = (code: string, details: Record<string, unknown>) => async () => deps.alarm.raise({ level: 'page', source: 'chat', code, details });
  const clearOutbox = async () => {
    await payload.delete({ collection: 'alarm-deliveries', where: { id: { exists: true } }, overrideAccess: true });
  };

  /** A send service over in-memory ports whose insert fails while `failing` is on; alarms go to the real ops path. */
  function sendService(state: { failing: boolean; closed: boolean }, now: () => number, alarm: ChatSendDeps['alarm'] = { raise: (a) => deps.alarm.raise(a) }) {
    const limits: ChatLimits = {
      roomAllowed: async () => true,
      recordRoom: async () => {},
      slow: async () => ({ slowSeconds: 0, lastSentInRoomAt: null }),
      claimInterval: async () => ({ ok: true }),
      releaseInterval: async () => {},
      claimReaction: async () => ({ ok: true }),
    };
    const messages = {
      async insert(_db: unknown, row: NewChatMessage) {
        if (state.failing) throw new Error('db down');
        const stored: ChatMessageRow = { ...row, deletedAt: null, authorDeleted: false, publishedAt: null };
        return { row: stored, created: true };
      },
    } as unknown as ChatMessageStore;
    const sendDeps: ChatSendDeps = {
      config: { sendIntervalMs: 2_000, roomsPer10Min: 5, roomWindowMs: 600_000, slowModeSeconds: 0 },
      db: async () => ({}) as RightsDb,
      messages,
      publisher: { publishMessages: async () => 'off' },
      limits,
      observers: [],
      observerCtx: (at) => ({ now: at, fast: () => deps.redis }),
      clock: { now },
      catalogIsos: async () => new Set(['UA']),
      switches: async () => ({ ...DEFAULT_SWITCHES, chat: !state.closed, chatRooms: {} }),
      isBlocked: async () => ({ blocked: false }),
      hasPass: async () => false,
      profile: async () => ({ nick: 'alarmer', flagCode: 'UA', detectedFlag: null }),
      verdict: async () => 'allow',
      authorIdOf: async () => `a-${run}`,
      events: { internal: () => undefined, log: deps.log },
      log: deps.log,
      random: () => 0.5,
      alarm,
    };
    return createChatSendService(sendDeps);
  }

  beforeAll(async () => {
    fake = await startTelegramFake();
    deps = testDeps({}, fake.env);
    payload = await payloadOf(deps)();
    runner = startOpsTickerOf(deps, 500);
  }, 120_000);

  afterAll(async () => {
    chatFaults.reset();
    await runner?.stop();
    await fake?.close();
    if (payload) {
      await clearOutbox();
      for (const code of ['chat/publish-failed', 'chat/system-refused']) {
        for (const r of await logRows(code)) await payload.delete({ collection: 'log-alarms', id: r.id, overrideAccess: true });
      }
    }
  }, 60_000);

  it('chat/unavailable (page): > 5 % failed sends in a minute; chat-closed never counts', async () => {
    await clearOutbox();
    let at = T0;
    const now = () => at;

    // chat-closed refusals alone: a full window, no page.
    const closed = { failing: false, closed: true };
    const raised: unknown[] = [];
    const quiet = sendService(closed, now, { raise: (a) => void raised.push(a) });
    for (let i = 0; i < UNAVAILABLE_MIN_SENDS + 5; i += 1) {
      at += 100;
      const r = await quiet.send({ subject: `s-${run}`, device: 'd', edgeCountry: 'UA', room: 'world', text: `closed ${i}` });
      expect(r).toMatchObject({ ok: false, error: { code: 'unavailable', reason: 'chat-closed' } });
    }
    expect(raised).toEqual([]);

    const ms = await expectAlarmInTestChannel(
      { source: 'chat', code: 'chat/unavailable' },
      async () => {
        const state = { failing: false, closed: false };
        const svc = sendService(state, now);
        // 18 accepted + 2 failed writes = 10 % of 20 sends within one minute.
        for (let i = 0; i < UNAVAILABLE_MIN_SENDS; i += 1) {
          at += 1_000;
          state.failing = i >= UNAVAILABLE_MIN_SENDS - 2;
          const r = await svc.send({ subject: `s-${run}`, device: 'd', edgeCountry: 'UA', room: 'world', text: `hello ${i}` });
          expect(r.ok).toBe(!state.failing);
          if (!r.ok) expect(r.error).toMatchObject({ code: 'unavailable', retryAfterMs: 5_000 });
        }
      },
      fake,
    );
    expect(ms).toBeLessThan(60_000);
  }, 90_000);

  it('chat/publish-failed (log): a publish while the publish fault is on → log row; the kind renders in the channel', async () => {
    chatFaults.apply({ publish: true });
    try {
      const row: ChatMessageRow = {
        id: `alarm-${run}`,
        room: 'world',
        kind: 'regular',
        createdAt: T0,
        subjectId: null,
        authorId: null,
        nick: null,
        flagCode: null,
        badges: [],
        lang: null,
        text: 'x',
        replyTo: null,
        replyToSubject: null,
        system: null,
        moderation: 'ok',
        deletedAt: null,
        authorDeleted: false,
        publishedAt: null,
      };
      expect(await chatOf(deps).publisher.publishMessages('world', [row])).toBe('failed');
      await chatOf(deps).publisher.settled();
    } finally {
      chatFaults.reset();
    }
    await expectLogRow('chat/publish-failed');
    await clearOutbox();
    await expectAlarmInTestChannel({ source: 'chat', code: 'chat/publish-failed' }, pageRaise('chat/publish-failed', { room: 'world', class: 'chat' }), fake);
  }, 90_000);

  it('chat/system-refused (log): a refused toast kind → log row; the kind renders in the channel', async () => {
    await expect(
      chatSystemOf(deps).publishSystem({ room: 'world', kind: 'toast', payload: {}, id: `sk-${run}`, createdAt: T0 } as unknown as Parameters<
        ReturnType<typeof chatSystemOf>['publishSystem']
      >[0]),
    ).rejects.toBeInstanceOf(SystemKindRefused);
    await expectLogRow('chat/system-refused');
    await clearOutbox();
    await expectAlarmInTestChannel({ source: 'chat', code: 'chat/system-refused' }, pageRaise('chat/system-refused', { kind: 'toast', room: 'world' }), fake);
  }, 90_000);
});

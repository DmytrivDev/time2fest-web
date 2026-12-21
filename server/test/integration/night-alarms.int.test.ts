/**
 * SPEC-22a W-P1: the night list end to end over the Telegram fake.
 * AC-13: every `NIGHT_PAGE_KINDS` entry raised through the `POST /api/_test/alarm` door reaches the test channel ≤60 s
 * (`edge/origin-down` is proven by the Worker test of AC-2, so the loop skips it).
 * AC-8…AC-11: the realtime probe with a failing injected client (no Docker stop): 3 fails → one `realtime/unavailable` in
 * the channel, the next ok → `realtime/recovered` (log) with the downtime; the metric `realtime.check` is in the overview.
 * AC-14: a page alarm from the list unacknowledged for 15 min of virtual time → the unattended mode on with the cause
 * `alarm`, the chat reads it from the event and turns strict; acknowledging every open `page` alarm → off, chat relaxed.
 */
import { UnattendedChangedSchema } from '@time2fest/contracts/schemas';
import type { Payload } from 'payload';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestClock } from '../../src/clock';
import { chatThresholds } from '../../src/chat/mode';
import { alarmStoreOf, buildDispatcher, payloadOf, startOpsTickerOf, unattendedDepsOf } from '../../src/container';
import { DEFAULT_SETTINGS } from '../../src/domain/moderation/settings';
import { chatOf } from '../../src/endpoints/deps';
import type { Deps } from '../../src/endpoints/types';
import { buildOverview } from '../../src/ops/overview';
import { createRealtimeProbeJob, REALTIME_EVERY_MS, type RealtimeProbeClient } from '../../src/ops/realtimeProbe';
import type { OpsRunner } from '../../src/ops/runner';
import { findKind, NIGHT_PAGE_KINDS } from '../../src/registries/ops';
import { createChatUnattendedSubscriber } from '../../src/registries/subscribers';
import { evaluate, UNATTENDED_CHANGED_TOPIC, UNATTENDED_STATE, readUnattended } from '../../src/unattended/service';
import { overviewSourcesOf } from '../../src/adapters/overviewSources';
import { expectAlarmInTestChannel, ALARM_WAIT_MS } from '../support/expectAlarmInTestChannel';
import { startTelegramFake, type FakeTelegramHandle } from '../support/fakeTelegram';
import { post, testDeps } from './helpers';
import { makeAdmin, personMark, removeAdmins, rest, sessionCookie } from './payload-rest';

const OWNER = 'night-alarms-owner@example.com';
const PASSWORD = 'night-alarms-password-0001'; // check-secrets: allow test fake
const MIN = 60_000;
const INTERNAL = { t2fTrusted: true, t2fInternal: true };
const T = Date.parse('2027-03-12T12:00:00Z');

describe('night alarms (SPEC-22a)', { timeout: 900_000 }, () => {
  let fake: FakeTelegramHandle;
  let deps: Deps;
  let payload: Payload;
  let runner: OpsRunner | undefined;
  let dispatch: Awaited<ReturnType<typeof buildDispatcher>>;
  let owner: Record<string, string>;
  const testClock = () => createTestClock(deps.sharedClock!);

  const door = (source: string, code: string, level: 'page' | 'log' = 'page') => async () => {
    const res = await dispatch(post('/api/_test/alarm', { level, source, code }));
    expect(res.status).toBe(200);
  };
  // Repeats within 10 min of a delivered message of a kind are coalesced (alarms.md): start every kind from an empty outbox.
  const clearOutbox = async () => {
    await payload.delete({ collection: 'alarm-deliveries', where: { id: { exists: true } }, overrideAccess: true });
  };
  const ackAllOpen = async () => {
    for (const a of await alarmStoreOf(deps).listOpenPage()) {
      expect((await rest('POST', `/alarms/${a.id}/acknowledge`, { headers: owner })).status).toBe(200);
    }
  };

  // The base alarm saves the row without awaiting it inside `raise`: wait until the store shows it.
  const waitOpen = async (source: string): Promise<void> => {
    const end = Date.now() + 10_000;
    while (Date.now() < end) {
      if ((await alarmStoreOf(deps).listOpenPage()).some((a) => a.source === source)) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`no open page alarm of source ${source}`);
  };

  beforeAll(async () => {
    fake = await startTelegramFake();
    deps = testDeps({}, fake.env);
    payload = await payloadOf(deps)();
    dispatch = await buildDispatcher(deps);
    // The process probe must not look at a real Centrifugo while this file ticks: the tests inject their own client.
    deps.realtimeApi = undefined;
    await clearOutbox();
    await makeAdmin(payload, OWNER, PASSWORD, 'owner');
    owner = { cookie: await sessionCookie(payload, OWNER, PASSWORD), ...personMark() };
    runner = startOpsTickerOf(deps, 500);
  });

  afterAll(async () => {
    await runner?.stop();
    await fake?.close();
    if (deps) await testClock().reset();
    if (payload) {
      await payload.update({ collection: 'alarms', where: { acknowledgedAt: { exists: false } }, data: { acknowledgedAt: new Date().toISOString() }, overrideAccess: true, context: INTERNAL });
      const st = (await readUnattended(unattendedDepsOf(deps).store)).state;
      await payload.updateGlobal({ slug: UNATTENDED_STATE, data: { on: false, cause: null, manualAt: null, version: st.version, changedAt: null }, overrideAccess: true, context: INTERNAL });
      await removeAdmins(payload, [OWNER]);
    }
  });

  it('AC-13: every kind of the night list reaches the test channel within 60 s', async () => {
    const kinds = NIGHT_PAGE_KINDS.filter((k) => !(k.source === 'edge' && k.code === 'origin-down'));
    expect(kinds.length).toBe(NIGHT_PAGE_KINDS.length - 1);
    for (const k of kinds) {
      expect(findKind(k.source, k.code)?.alarm.level, `${k.source}/${k.code}`).toBe('page');
      await clearOutbox();
      const ms = await expectAlarmInTestChannel(k, door(k.source, k.code), fake);
      expect(ms, `${k.source}/${k.code}`).toBeLessThan(ALARM_WAIT_MS);
    }
    // The alarm throttles one kind to one raise a minute (platform/logger): the next tests raise two of these kinds again.
    await new Promise((r) => setTimeout(r, 61_000));
  }, 900_000);

  it('AC-8…AC-11: three failed checks → one realtime/unavailable in the channel; the next ok → recovered with the downtime', async () => {
    await ackAllOpen();
    await clearOutbox();
    let ok = false;
    const client: RealtimeProbeClient = { info: async () => (ok ? 'ok' : 'unavailable') };
    const job = createRealtimeProbeJob({ lease: deps.ops!.lease, alarm: deps.alarm, client: () => client });
    let now = Date.now();
    const step = async () => job.run((now += REALTIME_EVERY_MS));
    await step();
    await step();
    expect(job.status()).toMatchObject({ state: 'down', failStreak: 2 });
    const ms = await expectAlarmInTestChannel({ source: 'realtime', code: 'realtime/unavailable' }, async () => void (await step()), fake);
    expect(ms).toBeLessThan(ALARM_WAIT_MS);
    // One alarm per outage: a fourth failed check raises nothing more.
    await step();
    await waitOpen('realtime');
    const open = (await alarmStoreOf(deps).listOpenPage()).filter((a) => a.source === 'realtime');
    expect(open).toHaveLength(1);

    // AC-11: the metric is in the overview block.
    deps.realtimeProbe = job;
    const overview = await buildOverview(await overviewSourcesOf(deps));
    expect(overview.blocks.realtime).toMatchObject({ state: 'down', failStreak: 4 });

    // AC-10: recovery is a `log` alarm with the downtime in the details.
    ok = true;
    const recovered = await step();
    expect(recovered).toMatchObject({ result: 'ran', ok: true });
    expect((recovered as { recoveredAfterMs: number }).recoveredAfterMs).toBe(4 * REALTIME_EVERY_MS);
    expect(job.status().state).toBe('ok');
    await job.release();
    await ackAllOpen();
  }, 300_000);

  it('AC-14: an unacknowledged page alarm → +15 min virtual → unattended on (cause alarm) → chat strict; acknowledge → off, chat relaxed', async () => {
    await ackAllOpen();
    const ud = unattendedDepsOf(deps);
    const st = (await readUnattended(ud.store)).state;
    await payload.updateGlobal({ slug: UNATTENDED_STATE, data: { on: false, cause: null, manualAt: null, version: st.version, changedAt: null }, overrideAccess: true, context: INTERNAL });
    await payload.delete({ collection: 'unattended-windows', where: { id: { exists: true } }, overrideAccess: true, context: INTERNAL });
    const sub = createChatUnattendedSubscriber(async () => deps);
    const deliver = async (afterId: number) => {
      const events = (await payload.find({ collection: 'internal-events', where: { and: [{ id: { greater_than: afterId } }, { topic: { equals: UNATTENDED_CHANGED_TOPIC } }] }, sort: 'id', pagination: false, overrideAccess: true, depth: 0 })).docs as unknown as { id: number; payload: unknown }[];
      expect(events).toHaveLength(1);
      const parsed = UnattendedChangedSchema.parse(events[0]!.payload);
      await sub.handle({ id: String(events[0]!.id), topic: UNATTENDED_CHANGED_TOPIC, version: parsed.version, payload: events[0]!.payload, committedAt: Date.now() });
      return parsed;
    };
    const maxEvent = async () =>
      Number(((await payload.find({ collection: 'internal-events', sort: '-id', limit: 1, overrideAccess: true, depth: 0 })).docs[0] as { id: number } | undefined)?.id ?? 0);

    await testClock().set({ at: T, frozen: true });
    await door('scheduler', 'lag')();
    await waitOpen('scheduler');
    expect((await evaluate(ud, null, T + 15 * MIN - 1_000)).state.on).toBe(false);
    expect(chatThresholds(chatOf(deps).mode, DEFAULT_SETTINGS)).toBeUndefined();

    const base = await maxEvent();
    await testClock().set({ at: T + 15 * MIN, frozen: true });
    const on = await evaluate(ud, null, T + 15 * MIN);
    expect(on.state).toMatchObject({ on: true, cause: 'alarm' });
    expect(await deliver(base)).toMatchObject({ on: true, cause: 'alarm' });
    // Strict chat: the unattended verdict pair replaces the day pair.
    expect(chatOf(deps).mode.unattended()).toBe(true);
    expect(chatThresholds(chatOf(deps).mode, DEFAULT_SETTINGS)).toEqual({ review: DEFAULT_SETTINGS.unattendedReviewThreshold, block: DEFAULT_SETTINGS.unattendedBlockThreshold });

    const base2 = await maxEvent();
    await ackAllOpen();
    const off = await evaluate(ud, null, T + 16 * MIN);
    expect(off.state.on).toBe(false);
    expect(await deliver(base2)).toMatchObject({ on: false });
    expect(chatOf(deps).mode.unattended()).toBe(false);
    expect(chatThresholds(chatOf(deps).mode, DEFAULT_SETTINGS)).toBeUndefined();
  }, 120_000);
});

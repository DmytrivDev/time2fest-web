/**
 * SPEC-15 W27 — "met" (AC-32, AC-33, AC-34, EC-6, EC-7) against the real Postgres and the seeded catalog: the real
 * `chat-met` row of the moments registry driven by a scheduler built like the process one (narrowed to UTC+1, private
 * lease, shared test clock set by the doors).
 * - at 2026-12-31T23:00:15Z World gets ONE `country-midnight` with every UTC+1 country, each country room its own,
 *   `createdAt` = the instant, ids `met:<instant>:<room>`; a second run creates nothing (same ids);
 * - the `metFail` fault fails the first attempt; the scheduler's retry completes → one message per room;
 * - scheduler down over the stamp, resumed at m + 6 min → no message, one journal line, alarm `chat/system-refused`;
 * - the run duration is measured (T2F_MEASURE `chat-met-run`) and stays under the scheduler lag budget;
 * - A15-06: the same at the seeded catalog's LARGEST instant (most countries at one stamp; T2F_MEASURE
 *   `chat-met-run-largest`), three fresh runs, max under the lag budget.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SeasonMoment } from '@time2fest/rules/time';
import { chatFaults } from '../../src/chat/faults';
import { CHAT_MET_ACTION, MET_SKIP_ACTION } from '../../src/chat/met';
import { LAG_ALARM_MS } from '../../src/domain/scheduler/late';
import type { AlarmInput } from '../../src/ports';
import { momentActionsFor } from '../../src/registries/moments';
import type { MomentActionRow } from '../../src/scheduler/ports';
import { printMeasure } from './measure';
import { bootHarness, captureLog, MIN, probeRow, SEC, testScheduler, until, zoneSource, type Harness, type ProbeCall, type TestScheduler } from './scheduler-support';

const ZONE = 'utc+0100';
const STAMP = Date.parse('2026-12-31T23:00:15Z');

interface MetRow {
  id: string;
  room: string;
  kind: string;
  created_at: string;
  system: { kind: string; countries: { iso: string; gender: string | null }[]; eventIds: string[] };
  subject_id: string | null;
  moderation: string;
}

describe('chat "met" moment action', { timeout: 180_000 }, () => {
  let h: Harness;
  let stamps: SeasonMoment[] = [];
  let isos: string[] = [];
  const durations: number[] = [];
  const running: TestScheduler[] = [];
  const alarms: AlarmInput[] = [];

  const metRow = (): MomentActionRow => {
    const row = momentActionsFor('test').find((r) => r.key === CHAT_MET_ACTION);
    if (!row) throw new Error('no chat-met row in the test class');
    return row;
  };
  /** The real row, timed. */
  const timed = (): MomentActionRow => {
    const row = metRow();
    return {
      ...row,
      async run(group, ctx) {
        const t = performance.now();
        try {
          await row.run(group, ctx);
        } finally {
          durations.push(performance.now() - t);
        }
      },
    };
  };
  const rows = async (): Promise<MetRow[]> =>
    (await h.pool.query<MetRow>(`SELECT id, room, kind, created_at, system, subject_id, moderation FROM chat_messages WHERE id LIKE $1 ORDER BY id`, [`met:${STAMP}:%`])).rows;
  const clear = () => h.pool.query(`DELETE FROM chat_messages WHERE id LIKE 'met:%'`);

  async function start(extra: MomentActionRow[] = []): Promise<TestScheduler> {
    const s = testScheduler(h.deps, { rows: [timed(), ...extra], source: zoneSource(h.deps, ZONE), log: captureLog().log });
    running.push(s);
    s.handle.start();
    await until(() => s.handle.status().lease.acting, 15_000, 'scheduler acting');
    return s;
  }
  async function stop(s: TestScheduler): Promise<void> {
    await s.handle.stop();
    running.splice(running.indexOf(s), 1);
    await h.clock({ frozen: true });
  }
  const allRooms = () => ['world', ...isos.map((i) => `country:${i}`)].sort();

  beforeAll(async () => {
    h = await bootHarness();
    const raise = h.deps.alarm.raise.bind(h.deps.alarm);
    vi.spyOn(h.deps.alarm, 'raise').mockImplementation((a) => {
      alarms.push(a);
      raise(a);
    });
    stamps = (await h.moments()).filter((m) => m.kind === 'event-stamp' && m.zoneId === ZONE && m.at === STAMP && m.hidden !== true);
    isos = [...new Set(stamps.map((m) => String(m.countryIso).toUpperCase()))];
    expect(isos.length).toBeGreaterThanOrEqual(2);
    expect(isos).toContain('DE');
    await clear();
  }, 120_000);

  afterAll(async () => {
    for (const s of [...running]) await s.handle.stop();
    chatFaults.reset();
    await clear().catch(() => {});
    await h?.close();
  }, 120_000);

  it('AC-33, EC-6: at m + 15 s World gets one message with every UTC+1 country, each country room its own; a rerun adds nothing', async () => {
    const s = await start();
    try {
      await h.nightRun({ speed: 1, from: STAMP - 3 * SEC });
      const got = await until(async () => {
        const r = await rows();
        return r.length === isos.length + 1 ? r : undefined;
      }, 20_000, 'met rows');
      expect(got.map((r) => r.room).sort()).toEqual(allRooms());
      const world = got.find((r) => r.room === 'world');
      expect(world).toMatchObject({ id: `met:${STAMP}:world`, kind: 'system', subject_id: null, moderation: 'ok' });
      expect(Number(world?.created_at)).toBe(STAMP);
      expect(world?.system.kind).toBe('country-midnight');
      expect(world?.system.countries.map((c) => c.iso).sort()).toEqual([...isos].sort());
      expect(world?.system.eventIds.sort()).toEqual(stamps.map((m) => m.eventId).sort());
      const de = got.find((r) => r.room === 'country:DE');
      expect(de?.id).toBe(`met:${STAMP}:country:DE`);
      expect(de?.system.countries.map((c) => c.iso)).toEqual(['DE']);
      expect(Number(de?.created_at)).toBe(STAMP);
      for (const r of got) expect(JSON.stringify(r)).not.toMatch(/toast/i);
    } finally {
      await stop(s);
    }
    // A second run of the same instant (new epoch) uses the same ids: nothing new.
    const before = (await rows()).map((r) => r.id);
    const s2 = await start();
    try {
      const epoch = await h.nightRun({ speed: 1, from: STAMP - 2 * SEC });
      await until(async () => (await h.runRows(epoch, CHAT_MET_ACTION)).some((r) => r.status === 'done'), 20_000, 'second run done');
      expect((await rows()).map((r) => r.id)).toEqual(before);
    } finally {
      await stop(s2);
    }
  });

  it('AC-34: the first attempt fails (fault) → the scheduler retries with the same ids → one message per room', async () => {
    await clear();
    chatFaults.apply({ metFail: true });
    const s = await start();
    try {
      const epoch = await h.nightRun({ speed: 1, from: STAMP - 2 * SEC });
      await until(async () => (await h.runRows(epoch, CHAT_MET_ACTION)).some((r) => r.status === 'done'), 25_000, 'retried run done');
      expect(chatFaults.get().metFail).toBe(false);
      const got = await rows();
      expect(got.map((r) => r.room).sort()).toEqual(allRooms());
      expect(new Set(got.map((r) => r.id)).size).toBe(got.length);
    } finally {
      chatFaults.reset();
      await stop(s);
    }
  });

  it('AC-34, EC-7: scheduler down over the stamp, resumed at m + 6 min → no message, journal line, alarm chat/system-refused', async () => {
    await clear();
    const calls: ProbeCall[] = [];
    const s = await start([probeRow('probe-moment', ['event-moment'], 'always', calls)]);
    try {
      const fromAlarm = alarms.length;
      const epoch = await h.nightRun({ speed: 1, from: STAMP - 25 * SEC });
      // The midnight moments (m = stamp − 15 s) are 10 s ahead: pause before them, then jump past m + 6 min.
      await until(() => s.handle.status().lease.acting, 5_000, 'acting');
      s.handle.pause();
      await h.clock({ at: STAMP - 15 * SEC + 6 * MIN });
      s.handle.resume();
      const run = await until(async () => (await h.runRows(epoch, CHAT_MET_ACTION)).find((r) => r.status !== 'started'), 25_000, 'late run settled');
      expect(run.status).toBe('done');
      expect(await rows()).toEqual([]);
      const journal = (
        await h.payload.find({ collection: 'audit-log', where: { action: { equals: MET_SKIP_ACTION } }, overrideAccess: true, depth: 0, sort: '-id', limit: 1 })
      ).docs as unknown as { actor: { ref: string }; target: { collection: string; ref: string }; after: { at: number; lateMs: number; eventIds: string[] } }[];
      expect(journal[0]?.target.collection).toBe('chat_messages');
      expect(journal[0]?.actor.ref).toBe('chat');
      expect(journal[0]?.after.at).toBe(STAMP);
      expect(journal[0]?.after.lateMs).toBeGreaterThan(5 * MIN);
      expect(alarms.slice(fromAlarm).filter((a) => a.code === 'chat/system-refused')).toEqual([
        { level: 'log', source: 'chat', code: 'chat/system-refused', details: { kind: 'country-midnight', room: 'world' } },
      ]);
    } finally {
      await stop(s);
    }
  });

  it('A15-06: at the largest instant of the seeded catalog the run stays under the scheduler lag budget', async () => {
    const all = (await h.moments()).filter((m) => m.kind === 'event-stamp' && m.hidden !== true);
    const byAt = new Map<number, SeasonMoment[]>();
    for (const m of all) byAt.set(m.at, [...(byAt.get(m.at) ?? []), m]);
    const countriesOf = (ms: SeasonMoment[]) => new Set(ms.map((m) => String(m.countryIso).toUpperCase()));
    const [at, ms] = [...byAt.entries()].sort((a, b) => countriesOf(b[1]).size - countriesOf(a[1]).size)[0]!;
    const rooms = countriesOf(ms).size + 1;
    const zones = [...new Set(ms.map((m) => String(m.zoneId)))];
    const big: number[] = [];
    const timedBig = (): MomentActionRow => {
      const row = metRow();
      return {
        ...row,
        async run(group, ctx) {
          const t = performance.now();
          try {
            await row.run(group, ctx);
          } finally {
            big.push(performance.now() - t);
          }
        },
      };
    };
    const count = async () => Number((await h.pool.query<{ n: string }>(`SELECT count(*) AS n FROM chat_messages WHERE id LIKE $1`, [`met:${at}:%`])).rows[0]?.n ?? 0);
    for (let i = 0; i < 3; i += 1) {
      await clear();
      const s = testScheduler(h.deps, { rows: [timedBig()], source: zoneSource(h.deps, zones), log: captureLog().log });
      running.push(s);
      s.handle.start();
      try {
        await until(() => s.handle.status().lease.acting, 15_000, 'scheduler acting');
        await h.nightRun({ speed: 1, from: at - 3 * SEC });
        await until(async () => ((await count()) === rooms ? true : undefined), 30_000, 'largest instant met rows');
      } finally {
        await stop(s);
      }
    }
    process.stdout.write(`T2F_MEASURE_INFO ${JSON.stringify({ at: new Date(at).toISOString(), zones, rooms })}\n`);
    const sum = printMeasure('chat-met-run-largest', big);
    expect(big.length).toBeGreaterThanOrEqual(3);
    expect(sum.max).toBeLessThan(LAG_ALARM_MS);
  });

  it('the run stays light: every measured run is under the scheduler lag budget', () => {
    expect(durations.length).toBeGreaterThanOrEqual(3);
    const s = printMeasure('chat-met-run', durations);
    expect(s.max).toBeLessThan(LAG_ALARM_MS);
  });
});

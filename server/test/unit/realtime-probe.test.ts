/**
 * SPEC-22a AC-8…AC-11: the pure streak rule and the probe job over fake ports (no Docker, no database).
 */
import { describe, expect, it } from 'vitest';
import { initialRealtimeState, nextRealtimeState, REALTIME_FAIL_STREAK } from '../../src/domain/ops/realtimeProbe';
import type { Alarm } from '../../src/ports';
import { createRealtimeProbeJob, REALTIME_EVERY_MS, type RealtimeProbeClient } from '../../src/ops/realtimeProbe';

describe('realtime streak rule (AC-9, AC-10)', () => {
  it('raises once on the third failure in a row and not again while down', () => {
    let s = initialRealtimeState;
    const raised: boolean[] = [];
    for (let i = 0; i < 6; i++) {
      const d = nextRealtimeState(s, false, 1_000 * i);
      s = d.state;
      raised.push(d.raise);
    }
    expect(raised).toEqual([false, false, true, false, false, false]);
    expect(REALTIME_FAIL_STREAK).toBe(3);
  });

  it('a success resets the streak: two failures, ok, two failures raise nothing', () => {
    let s = initialRealtimeState;
    for (const ok of [false, false, true, false, false]) {
      const d = nextRealtimeState(s, ok, 0);
      expect(d.raise).toBe(false);
      expect(d.recoveredAfterMs).toBeNull();
      s = d.state;
    }
  });

  it('recovery after a raised outage reports the downtime from the first failure; a second outage raises again', () => {
    let s = initialRealtimeState;
    for (const at of [10_000, 40_000, 70_000]) s = nextRealtimeState(s, false, at).state;
    const rec = nextRealtimeState(s, true, 130_000);
    expect(rec.recoveredAfterMs).toBe(120_000);
    s = rec.state;
    expect(nextRealtimeState(s, true, 160_000).recoveredAfterMs).toBeNull();
    for (const at of [200_000, 230_000]) s = nextRealtimeState(s, false, at).state;
    expect(nextRealtimeState(s, false, 260_000).raise).toBe(true);
  });
});

describe('realtime probe job (AC-8, AC-11)', () => {
  const lease = (held: boolean) => ({ acquire: async () => held, release: async () => {} });
  function setup(results: ('ok' | 'unavailable')[], held = true) {
    const raised: { level: string; code: string }[] = [];
    const alarm = { raise: (a: { level: string; code: string }) => void raised.push({ level: a.level, code: a.code }) } as unknown as Alarm;
    let i = 0;
    const client: RealtimeProbeClient = { info: async () => results[Math.min(i++, results.length - 1)] ?? 'ok' };
    const job = createRealtimeProbeJob({ lease: lease(held), alarm, client: () => client });
    return { job, raised };
  }

  it('runs every 30 s, raises realtime/unavailable once after 3 failures, logs recovered with the downtime', async () => {
    const { job, raised } = setup(['unavailable', 'unavailable', 'unavailable', 'unavailable', 'ok']);
    expect(job.status().state).toBe('unknown');
    let now = 1_000_000;
    expect((await job.run(now)).result).toBe('ran');
    expect((await job.run(now + 1_000)).result).toBe('idle');
    for (let i = 0; i < 3; i++) await job.run((now += REALTIME_EVERY_MS));
    expect(raised).toEqual([{ level: 'page', code: 'realtime/unavailable' }]);
    expect(job.status()).toMatchObject({ state: 'down', failStreak: 4 });
    await job.run((now += REALTIME_EVERY_MS));
    expect(raised.at(-1)).toEqual({ level: 'log', code: 'realtime/recovered' });
    expect(job.status().state).toBe('ok');
  });

  it('does nothing without the lease or without a client', async () => {
    expect((await setup(['unavailable'], false).job.run(0)).result).toBe('not-held');
    const job = createRealtimeProbeJob({ lease: lease(true), alarm: { raise() {} } as unknown as Alarm, client: () => undefined });
    expect((await job.run(0)).result).toBe('off');
  });
});

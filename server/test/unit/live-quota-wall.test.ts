/**
 * The test site moved to the New Year's night (SPEC-21b, 2026-12-25): its real YouTube calls are counted, and refused on the
 * blackout days, by the wall clock; a page announced for another year is no celebration of this one.
 */
import { describe, expect, it } from 'vitest';
import { isAbandoned } from '../../src/domain/live/autopilot';
import { LIVE_DEFAULTS } from '../../src/domain/live/config';
import { countedCall } from '../../src/live/quotaCall';

const at = (iso: string) => Date.parse(iso);

async function run(virtual: string, wall?: string) {
  const days: string[] = [];
  const res = await countedCall(
    {
      quota: { read: async (d: string) => (days.push(d), {}), charge: async () => 1, mark80: async () => false, markExceeded: async () => false } as never,
      alarm: { raise: () => undefined },
      clock: { now: () => at(virtual) },
      cfg: LIVE_DEFAULTS,
      caller: { envClass: 'rehearsal', adapter: 'real', ...(wall ? { wallNow: () => at(wall) } : {}) },
    },
    'search',
    async () => 'answer',
  );
  return { res, days };
}

describe('the YouTube quota of the test site', () => {
  it('the site at 31.12, the wall clock at 27.12: the call runs and is counted on 27.12', async () => {
    const { res, days } = await run('2026-12-31T15:05:00Z', '2026-12-27T15:05:00Z');
    expect(res).toEqual({ ok: true, value: 'answer' });
    expect(days).toEqual(['2026-12-27']);
  });

  it('the real night stays closed, whatever time the site shows', async () => {
    const { res } = await run('2026-12-25T12:00:00Z', '2026-12-31T12:00:00Z');
    expect(res).toEqual({ ok: false, refusal: 'blackout' });
  });
});

describe('isAbandoned', () => {
  const now = at('2026-12-25T21:00:00Z');
  it('announced for the last New Year and never started', () => {
    expect(isAbandoned({ liveBroadcastContent: 'upcoming', scheduledStartTime: at('2026-01-01T02:53:19Z') }, now)).toBe(true);
  });
  it('late today, ahead, without a time, or running: stays', () => {
    expect(isAbandoned({ liveBroadcastContent: 'upcoming', scheduledStartTime: now - 3_600_000 }, now)).toBe(false);
    expect(isAbandoned({ liveBroadcastContent: 'upcoming', scheduledStartTime: now + 3_600_000 }, now)).toBe(false);
    expect(isAbandoned({ liveBroadcastContent: 'upcoming', scheduledStartTime: null }, now)).toBe(false);
    expect(isAbandoned({ liveBroadcastContent: 'live', scheduledStartTime: at('2026-01-01T00:00:00Z') }, now)).toBe(false);
  });
});

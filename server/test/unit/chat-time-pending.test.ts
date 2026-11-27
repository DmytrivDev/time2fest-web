/** SPEC-15 W30 — the "time to be confirmed" rule and subscriber (AC-37, AC-38, EC-8, EC-9) with fake ports. */
import { describe, expect, it } from 'vitest';
import { createTimePendingSubscriber, runTimePending, timePendingMessageId, type TimePendingDeps } from '../../src/chat/timePending';
import type { PublishSystemInput } from '../../src/chat/system';
import { TIME_PENDING_LEAD_MS, timePendingDecision } from '../../src/domain/chat/timePending';
import type { InternalEvent } from '../../src/events/ports';

const MIN = 60_000;
const M = Date.parse('2026-12-31T23:00:00Z');
const iso = (t: number) => new Date(t).toISOString();

describe('timePendingDecision', () => {
  it('AC-37: moved at m − 30 min → publish', () => {
    expect(timePendingDecision({ before: null, after: { moment: M + 5 * MIN }, baseMoment: M, at: M - 30 * MIN, now: M - 30 * MIN })).toEqual({
      publish: true,
      before: M,
      after: M + 5 * MIN,
    });
  });

  it('AC-37: a second correction (from patch to patch) also publishes', () => {
    expect(timePendingDecision({ before: { moment: M + 5 * MIN }, after: { moment: M + 2 * MIN }, baseMoment: M, at: M - 10 * MIN, now: M - 10 * MIN }).publish).toBe(true);
  });

  it('AC-37: removing a moment correction (back to the base) publishes', () => {
    expect(timePendingDecision({ before: { moment: M + 5 * MIN }, after: null, baseMoment: M, at: M - 10 * MIN, now: M - 10 * MIN }).publish).toBe(true);
  });

  it('AC-38: the same moment → no publish', () => {
    expect(timePendingDecision({ before: null, after: { moment: M, hidden: false }, baseMoment: M, at: M - 10 * MIN, now: M - 10 * MIN })).toEqual({
      publish: false,
      reason: 'same-moment',
    });
    expect(timePendingDecision({ before: { moment: M + MIN }, after: { moment: M + MIN, isMain: true } as never, baseMoment: M, at: M - MIN, now: M - MIN }).publish).toBe(false);
  });

  it('AC-38: more than 2 h before the earlier moment → no publish; exactly 2 h → publish', () => {
    const earlier = M - 10 * MIN;
    const tooEarly = earlier - TIME_PENDING_LEAD_MS - 1;
    expect(timePendingDecision({ before: null, after: { moment: earlier }, baseMoment: M, at: tooEarly, now: tooEarly })).toEqual({ publish: false, reason: 'too-early' });
    const edge = earlier - TIME_PENDING_LEAD_MS;
    expect(timePendingDecision({ before: null, after: { moment: earlier }, baseMoment: M, at: edge, now: edge }).publish).toBe(true);
  });

  it('AC-38: the new moment has passed → no publish', () => {
    expect(timePendingDecision({ before: null, after: { moment: M - MIN }, baseMoment: M, at: M - MIN, now: M - MIN })).toEqual({ publish: false, reason: 'passed' });
    expect(timePendingDecision({ before: null, after: { moment: M + MIN }, baseMoment: M, at: M + 2 * MIN, now: M + 2 * MIN }).publish).toBe(false);
  });

  it('AC-38, EC-9: hidden by the correction → no publish', () => {
    expect(timePendingDecision({ before: null, after: { moment: M + 5 * MIN, hidden: true }, baseMoment: M, at: M - 30 * MIN, now: M - 30 * MIN })).toEqual({
      publish: false,
      reason: 'hidden',
    });
  });
});

function fakes(now: number) {
  const calls: PublishSystemInput[] = [];
  const ids = new Set<string>();
  const deps: TimePendingDeps = {
    system: {
      async publishSystem(input) {
        calls.push(input);
        const created = !ids.has(input.id);
        ids.add(input.id);
        return { created, row: {} as never };
      },
    },
    eventOf: async (id) => (id === 'evt_de_2027' ? { countryIso: 'DE', moment: M } : null),
    now: () => now,
    log: { info: () => {}, warn: () => {}, error: () => {} },
  };
  return { deps, calls };
}

const payload = (version: number, after: Record<string, unknown> | null, at: number, before: Record<string, unknown> | null = null) => ({
  eventId: 'evt_de_2027',
  before,
  after,
  version,
  at: iso(at),
  actor: { kind: 'owner', label: 'owner' },
});

describe('runTimePending', () => {
  it('AC-37: publishes to the country room and World with ids from (event, version); a replay adds nothing', async () => {
    const at = M - 30 * MIN;
    const { deps, calls } = fakes(at);
    expect(await runTimePending(deps, payload(7, { moment: M + 5 * MIN }, at))).toEqual(['country:DE', 'world']);
    expect(calls.map((c) => [c.room, c.kind, c.id, c.payload, c.createdAt])).toEqual([
      ['country:DE', 'time-pending', 'tp:evt_de_2027:7:country:DE', { eventId: 'evt_de_2027' }, at],
      ['world', 'time-pending', 'tp:evt_de_2027:7:world', { eventId: 'evt_de_2027' }, at],
    ]);
    expect(await runTimePending(deps, payload(7, { moment: M + 5 * MIN }, at))).toEqual([]);
    // EC-8: another correction → two more.
    expect(await runTimePending(deps, payload(8, { moment: M + 2 * MIN }, at + MIN, { moment: M + 5 * MIN }))).toEqual(['country:DE', 'world']);
  });

  it('AC-38: unknown event, invalid payload or a failing rule → nothing published', async () => {
    const { deps, calls } = fakes(M - 30 * MIN);
    expect(await runTimePending(deps, { ...payload(1, { moment: M + MIN }, M - 30 * MIN), eventId: 'evt_unknown' })).toEqual([]);
    expect(await runTimePending(deps, { eventId: 'evt_de_2027' })).toEqual([]);
    expect(await runTimePending(deps, payload(1, { hidden: true }, M - 30 * MIN))).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('a long event id keeps the message id within 64 characters', () => {
    const id = timePendingMessageId('e'.repeat(100), 3, 'country:DE');
    expect(id.length).toBeLessThanOrEqual(64);
    expect(id).toMatch(/^tp:[0-9a-f]{16}:3:country:DE$/);
    expect(timePendingMessageId('evt_x', 3, 'world')).toBe('tp:evt_x:3:world');
  });

  it('the subscriber is non-blocking and logs a failure without throwing', async () => {
    const warns: Record<string, unknown>[] = [];
    const { deps } = fakes(M - 30 * MIN);
    const failing: TimePendingDeps = {
      ...deps,
      system: {
        publishSystem: async () => {
          throw new Error('db down');
        },
      },
      log: { ...deps.log, warn: (f) => warns.push(f) },
    };
    const sub = createTimePendingSubscriber(async () => failing);
    const event: InternalEvent = { id: '42', topic: sub.topic, version: 1, payload: payload(1, { moment: M + MIN }, M - 30 * MIN), committedAt: 0 };
    expect(sub.handle(event)).toBeUndefined();
    await sub.idle();
    expect(warns).toEqual([{ event: 'chat/time-pending-failed', eventId: '42', err: 'Error' }]);
    expect(sub.key).toBe('chat-time-pending');
    expect(sub.topic).toBe('event-patch.changed');
  });
});

/** SPEC-15 W25, W26, AC-33, AC-34, EC-6, EC-7: "met" grouping and the run's lateness / retry rules. */
import { describe, expect, it } from 'vitest';
import type { SeasonMoment } from '@time2fest/rules/time';
import { createChatFaults } from '../../src/chat/faults';
import { CHAT_MET_ACTION, createMetAction, MET_SKIP_ACTION, runMet, type MetDeps } from '../../src/chat/met';
import type { PublishSystemInput } from '../../src/chat/system';
import { genderValue, MET_LATE_MS, metMessages, metTooLate } from '../../src/domain/chat/met';
import type { AlarmInput } from '../../src/ports';
import type { MomentActionGroup } from '../../src/scheduler/ports';

const AT = Date.UTC(2026, 11, 31, 23, 0, 15);
const genders: Record<string, 'm' | 'f' | 'n' | 'pl'> = { DE: 'n', PL: 'f', NG: 'f' };
const genderOf = (iso: string) => genders[iso] ?? null;

function stamp(eventId: string, countryIso: string, zoneId: string, extra: Partial<SeasonMoment> = {}): SeasonMoment {
  return { key: `event-stamp:${eventId}`, kind: 'event-stamp', at: AT, rank: 3, order: 0, eventId, countryIso, zoneId, ...extra };
}

describe('metMessages', () => {
  it('two zones with the same midnight → one World message with both sets, one per country (EC-6)', () => {
    const moments = [stamp('de-berlin', 'DE', 'utc+01'), stamp('de-munich', 'DE', 'utc+01'), stamp('ng-lagos', 'NG', 'utc+01-b'), stamp('pl-warsaw', 'PL', 'utc+01')];
    const out = metMessages(AT, moments, genderOf);
    expect(out.map((m) => m.room)).toEqual(['world', 'country:DE', 'country:NG', 'country:PL']);
    expect(out[0]).toEqual({
      id: `met:${AT}:world`,
      room: 'world',
      createdAt: AT,
      system: {
        kind: 'country-midnight',
        countries: [
          { iso: 'DE', gender: 'n' },
          { iso: 'NG', gender: 'f' },
          { iso: 'PL', gender: 'f' },
        ],
        eventIds: ['de-berlin', 'de-munich', 'ng-lagos', 'pl-warsaw'],
      },
    });
    expect(out[1]).toEqual({ id: `met:${AT}:country:DE`, room: 'country:DE', createdAt: AT, system: { kind: 'country-midnight', countries: [{ iso: 'DE', gender: 'n' }], eventIds: ['de-berlin', 'de-munich'] } });
    expect(metMessages(AT, moments, genderOf)).toEqual(out);
  });

  it('hidden events and moments without a valid ISO are left out; nothing left → no message', () => {
    expect(metMessages(AT, [stamp('x', 'DE', 'z', { hidden: true }), stamp('y', 'Germany', 'z')], genderOf)).toEqual([]);
    expect(metMessages(AT, [stamp('p', 'pl', 'z')], () => null)[0]?.system.countries).toEqual([{ iso: 'PL', gender: null }]);
  });

  it('gender narrowing and the 5 min rule', () => {
    expect(genderValue('pl')).toBe('pl');
    expect(genderValue('x')).toBeNull();
    expect(genderValue(undefined)).toBeNull();
    expect(metTooLate(MET_LATE_MS)).toBe(false);
    expect(metTooLate(MET_LATE_MS + 1)).toBe(true);
  });
});

function deps() {
  const stored = new Set<string>();
  const calls: PublishSystemInput[] = [];
  const alarms: AlarmInput[] = [];
  const journal: { action: string; ref: string; after: Record<string, unknown>; at: number }[] = [];
  const faults = createChatFaults();
  const d: MetDeps = {
    system: {
      async publishSystem(input) {
        calls.push(input);
        const created = !stored.has(input.id);
        stored.add(input.id);
        return { created, row: {} as never };
      },
    },
    genderOf: async () => genderOf,
    faults,
    alarm: { raise: (a) => alarms.push(a) },
    async journal(action, ref, after, at) {
      journal.push({ action, ref, after, at });
    },
    log: { info() {}, warn() {}, error() {} },
  };
  return { d, stored, calls, alarms, journal, faults };
}

const group = (lateMs: number): MomentActionGroup => ({
  action: CHAT_MET_ACTION,
  at: AT,
  moments: [stamp('de-berlin', 'DE', 'utc+01'), stamp('pl-warsaw', 'PL', 'utc+01')],
  consequenceId: `chat-met:${AT}:1`,
  now: AT + lateMs,
  lateMs,
  runEpoch: 1,
});

describe('runMet', () => {
  it('publishes World + each country with deterministic ids; a second run creates nothing', async () => {
    const h = deps();
    expect(await runMet(group(0), h.d)).toEqual({ skipped: false, created: 3, rooms: 3 });
    expect(h.calls.map((c) => [c.room, c.kind, c.id, c.createdAt])).toEqual([
      ['world', 'country-midnight', `met:${AT}:world`, AT],
      ['country:DE', 'country-midnight', `met:${AT}:country:DE`, AT],
      ['country:PL', 'country-midnight', `met:${AT}:country:PL`, AT],
    ]);
    expect(await runMet(group(2_000), h.d)).toEqual({ skipped: false, created: 0, rooms: 3 });
    expect(h.stored.size).toBe(3);
  });

  it('metFail fails the first attempt once; the retry completes with one message per room (AC-34)', async () => {
    const h = deps();
    h.faults.apply({ metFail: true });
    await expect(runMet(group(0), h.d)).rejects.toThrow(/injected/);
    expect(h.stored.size).toBe(1);
    expect(h.faults.get().metFail).toBe(false);
    expect((await runMet(group(1_000), h.d)).created).toBe(2);
    expect([...h.stored]).toEqual([`met:${AT}:world`, `met:${AT}:country:DE`, `met:${AT}:country:PL`]);
  });

  it('more than 5 min late → no publish, one journal line, alarm chat/system-refused (EC-7)', async () => {
    const h = deps();
    expect(await runMet(group(6 * 60_000), h.d)).toEqual({ skipped: true, created: 0, rooms: 0 });
    expect(h.calls).toEqual([]);
    expect(h.journal).toEqual([{ action: MET_SKIP_ACTION, ref: `chat-met:${AT}:1`, after: { action: CHAT_MET_ACTION, at: AT, lateMs: 360_000, eventIds: ['de-berlin', 'pl-warsaw'] }, at: AT + 360_000 }]);
    expect(h.alarms).toEqual([{ level: 'log', source: 'chat', code: 'chat/system-refused', details: { kind: 'country-midnight', room: 'world' } }]);
  });

  it('the registry row: event-stamp, late always, SPEC-15', () => {
    const row = createMetAction(async () => deps().d);
    expect(row).toMatchObject({ key: 'chat-met', capability: 'SPEC-15', kinds: ['event-stamp'], late: 'always' });
  });
});

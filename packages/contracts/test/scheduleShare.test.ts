import { describe, expect, it } from 'vitest';
import { isScheduleShareId, parseScheduleShare, parseScheduleShareDisabled, parseSharedSchedule, scheduleSharePath } from '../src/scheduleShare';
import { scheduleShareDisabledSchema, scheduleShareSchema, sharedScheduleSchema } from '../src/schemas';

// "Share my schedule" (owner decision 2026-12-18): the zod-free guards agree with the zod schemas.
describe('schedule share wire', () => {
  const shares: unknown[] = [
    { id: 'abcdefghjk', showNick: true },
    { id: '2345678923', showNick: false },
    { id: 'abcdefghj', showNick: true },
    { id: 'abcdefghjo', showNick: true },
    { id: 'ABCDEFGHJK', showNick: true },
    { id: 'abcdefghjk', showNick: 'yes' },
    { id: 'abcdefghjk', showNick: true, subject: 'x' },
    null,
    [],
  ];
  const shared: unknown[] = [
    { nick: 'Ann', flagCode: 'UA', schedule: ['e1'] },
    { nick: null, flagCode: null, schedule: [] },
    { nick: null, flagCode: 'earth', schedule: [] },
    { nick: 'x'.repeat(65), flagCode: null, schedule: [] },
    { nick: null, flagCode: 'ua!', schedule: [] },
    { nick: null, flagCode: null, schedule: [''] },
    { nick: null, flagCode: null, schedule: Array(513).fill('e') },
    { nick: null, flagCode: null, schedule: [], email: 'a@b.c' },
    { nick: null, schedule: [] },
  ];

  it('guards and schemas agree', () => {
    for (const x of shares) expect(parseScheduleShare(x) !== null).toBe(scheduleShareSchema.safeParse(x).success);
    for (const x of shared) expect(parseSharedSchedule(x) !== null).toBe(sharedScheduleSchema.safeParse(x).success);
    for (const x of [{ ok: true }, { ok: false }, { ok: true, more: 1 }, {}]) {
      expect(parseScheduleShareDisabled(x) !== null).toBe(scheduleShareDisabledSchema.safeParse(x).success);
    }
  });

  it('id shape and read path', () => {
    expect(isScheduleShareId('abcdefghjk')).toBe(true);
    expect(isScheduleShareId('abcdefghjk ')).toBe(false);
    expect(scheduleSharePath('abcdefghjk')).toBe('/api/schedule/share/abcdefghjk');
  });
});

/** SPEC-22a [А7], AC-30: the next season's schedule from a schedule of an earlier one; `ops season:new` arguments. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ScheduleFileSchema } from '@time2fest/contracts/schemas';
import type { CatalogSchedule } from '@time2fest/contracts';
import { describe, expect, it } from 'vitest';
import { parseOpsArgs } from '../../src/cli/ops';
import { holidayYearOf, scheduleForSeason, seasonKeyOfHolidayYear } from '../../src/domain/catalog/nextSeason';

const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../data');
const schedule = JSON.parse(fs.readFileSync(path.join(dataDir, 'schedule.json'), 'utf8')) as CatalogSchedule;

describe('next season schedule', () => {
  it('keys: 2028 ↔ 2027-28; a bad year → null', () => {
    expect(seasonKeyOfHolidayYear('2028')).toBe('2027-28');
    expect(seasonKeyOfHolidayYear('2100')).toBe('2099-00');
    expect(seasonKeyOfHolidayYear('28')).toBeNull();
    expect(holidayYearOf('2027-28')).toBe(2028);
  });
  it('carries every zone and event to the new year at the same offset; ids get the year; still a valid schedule', () => {
    const now = Date.parse('2027-02-15T12:00:00.500Z');
    const next = scheduleForSeason(schedule, '2027-28', now);
    expect(next.season).toBe('2027-28');
    expect(next.generatedAt).toBe('2027-02-15T12:00:00Z');
    expect(ScheduleFileSchema.safeParse(next).success).toBe(true);
    for (const z of next.zones) {
      expect(Date.parse(z.midnightUtc)).toBe(Date.UTC(2028, 0, 1) - z.offsetMinutes * 60_000);
      for (const c of z.countries) for (const city of c.cities) for (const e of city.events) {
        expect(e.id).toMatch(/_2028$/);
        expect(e.midnightUtc).toBe(z.midnightUtc);
      }
    }
    expect(next.zones[0]!.midnightUtc).toBe('2027-12-31T10:00:00Z');
    expect(scheduleForSeason(next, '2027-28', now)).toBe(next);
  });
});

describe('ops season:new arguments', () => {
  it('parses key, dry run and source dir; refuses a bad key', () => {
    const ok = parseOpsArgs(['season:new', '--key', '2028', '--dry-run']);
    expect(ok).toMatchObject({ ok: true, command: { cmd: 'season:new', year: '2028', apply: false } });
    expect(parseOpsArgs(['season:new', '--key', '2028'])).toMatchObject({ ok: true, command: { apply: true } });
    expect(parseOpsArgs(['season:new', '--key', '28']).ok).toBe(false);
    expect(parseOpsArgs(['season:new']).ok).toBe(false);
  });
});

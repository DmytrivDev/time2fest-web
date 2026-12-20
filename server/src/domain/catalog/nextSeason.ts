/**
 * Next season's schedule (SPEC-22a [А7], AC-30), ring 1: pure.
 * The holiday year `Y` (`--key 2028`) is the season `2027-28`. `data/schedule.json` is generated for one year
 * (`scripts/build_schedule.py` is fixed to 2027), so a schedule of an earlier season is carried to `Y`: every zone and
 * event keeps its UTC offset, its midnight becomes `Y-01-01T00:00` local (`Date.UTC(Y,0,1) − offset`), and an event id
 * `evt_<city>_<year>` becomes `evt_<city>_<Y>`. A schedule already of season `Y` is taken as it is (a regenerated file).
 * Limit: an offset change between the years (a tzdb change) is not seen here; regenerate the file for that.
 */
import type { CatalogSchedule } from '@time2fest/contracts';

const YEAR = /^\d{4}$/;
const SEASON = /^(\d{4})-(\d{2})$/;

/** `2028` → `2027-28`; `null` for anything but a 4-digit year. */
export function seasonKeyOfHolidayYear(year: string): string | null {
  if (!YEAR.test(year)) return null;
  const y = Number(year);
  return `${y - 1}-${String(y % 100).padStart(2, '0')}`;
}

/** `2027-28` → 2028 (the year whose 1 January the season celebrates). */
export function holidayYearOf(seasonKey: string): number | null {
  const m = SEASON.exec(seasonKey);
  return m?.[1] ? Number(m[1]) + 1 : null;
}

const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** The schedule of season `seasonKey`, made from `source` (see the file note). `generatedAt` is `nowMs` (seconds). */
export function scheduleForSeason(source: CatalogSchedule, seasonKey: string, nowMs: number): CatalogSchedule {
  if (source.season === seasonKey) return source;
  const year = holidayYearOf(seasonKey);
  if (year === null) throw new Error(`season key ${JSON.stringify(seasonKey)} is not YYYY-YY`);
  const newYear = Date.UTC(year, 0, 1);
  return {
    ...source,
    season: seasonKey,
    generatedAt: iso(Math.floor(nowMs / 1000) * 1000),
    zones: source.zones.map((z) => {
      const midnightUtc = iso(newYear - z.offsetMinutes * 60_000);
      return {
        ...z,
        midnightUtc,
        countries: z.countries.map((c) => ({
          ...c,
          cities: c.cities.map((city) => ({
            ...city,
            events: city.events.map((e) => ({ ...e, id: e.id.replace(/_\d{4}$/, `_${year}`), midnightUtc })),
          })),
        })),
      };
    }),
  };
}

/**
 * `ops season:new --key <year> [--dry-run]` (SPEC-22a [А7], AC-30, EC-5): the catalog of the next holiday through
 * the existing catalog import. Application ring.
 * - The source is the source directory's `schedule.json` carried to the holiday year (`scheduleForSeason`) and its
 *   `countries.json` / prelaunch files as they are.
 * - Dry run: the import's add / change / unchanged / remove report, nothing written.
 * - Real run: one import transaction — the new season record (the old one stays: the old season's stamps,
 *   achievements, ratings and schedule keep their season key), zones moved to the new midnights, the new events in,
 *   the old imported events out, a `catalog.season-new` journal row and the usual `catalog.import` row.
 * - Idempotent: the season already current with nothing to change → nothing written.
 * - Refused (code 2): a bad year; a season older than the current one; the current season's holiday window not over
 *   yet (EC-5: `celebrationEndAt` of the stored zones).
 */
import type { CatalogSchedule } from '@time2fest/contracts';
import { ScheduleFileSchema } from '@time2fest/contracts/schemas';
import { celebrationEndAt } from '@time2fest/rules/time';
import { scheduleForSeason, seasonKeyOfHolidayYear } from '../domain/catalog/nextSeason';
import { importCatalog, SCHEDULE_FILE, type CatalogImportPorts } from './import';

export interface SeasonNewRun {
  apply: boolean;
  /** The holiday year (`2028` → season `2027-28`). */
  year: string;
  readSource(file: string): unknown;
}

export interface SeasonNewResult {
  code: 0 | 1 | 2;
  lines: string[];
  seasonKey?: string;
}

export async function newSeason(ports: CatalogImportPorts, run: SeasonNewRun): Promise<SeasonNewResult> {
  const key = seasonKeyOfHolidayYear(run.year);
  if (key === null) return { code: 2, lines: ['season:new: --key must be a 4-digit holiday year'] };
  const stored = await ports.store.read();
  const current = stored.season?.key ?? null;
  if (current !== null && /^\d{4}-\d{2}$/.test(current) && current > key) {
    return { code: 2, lines: [`season:new: season ${key} is older than the current season ${current}`] };
  }
  if (current !== key && stored.zones.length > 0) {
    const end = celebrationEndAt({ zones: stored.zones.map((z) => ({ midnightMs: Date.parse(String(z.midnightUtc)) })) });
    if (ports.clock.now() <= end) {
      return { code: 2, lines: [`season:new: the holiday window of season ${current ?? '?'} is open until ${new Date(end).toISOString()}`] };
    }
  }

  let schedule: CatalogSchedule;
  try {
    const parsed = ScheduleFileSchema.safeParse(run.readSource(SCHEDULE_FILE));
    if (!parsed.success) return { code: 1, lines: [`${SCHEDULE_FILE}: does not match the schedule schema`] };
    schedule = scheduleForSeason(parsed.data as CatalogSchedule, key, ports.clock.now());
  } catch {
    return { code: 1, lines: [`${SCHEDULE_FILE}: cannot be read`] };
  }
  const readSource = (file: string): unknown => (file === SCHEDULE_FILE ? schedule : run.readSource(file));
  const head = [`season:new ${key} (current ${current ?? 'none'})`];

  const dry = await importCatalog(ports, { apply: false, readSource, seasonKey: key });
  if (dry.code !== 0 || !run.apply) return { code: dry.code, lines: [...head, ...dry.lines], seasonKey: key };
  const p = dry.plan;
  if (current === key && p && p.counts.add + p.counts.change + p.removals.length === 0) {
    return { code: 0, lines: [...head, `season ${key} is already current; nothing to do`], seasonKey: key };
  }
  const done = await importCatalog(ports, { apply: true, readSource, seasonKey: key });
  return { code: done.code, lines: [...head, ...done.lines], seasonKey: key };
}

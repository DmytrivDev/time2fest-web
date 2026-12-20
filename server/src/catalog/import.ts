/**
 * `import catalog` (AC-64, AC-67, AC-75 to AC-78, AC-81), ring 3: the data files to the catalog in the
 * database. No Payload import: it works through ports.
 *
 * Order: validate both files against the shared schemas (nothing else happens when they fail), read the
 * stored rows, plan (add / change / same / skipped-admin-edited), and print the report. Only with `apply`
 * anything is written: in one transaction, the added and changed rows (each journaled as `system:import`
 * by the audit hook), the season meta, one summary journal row, and one `catalog.changed` event, the last
 * only if something changed.
 *
 * SPEC-24 (D6): the plan's `removals` (cities and events the files dropped, imported and never edited in the
 * admin) are deleted after the writes, events first; each removal gets its own journal row
 * (`catalog.import.remove`, `before` = the stored row) that the owner can undo like a change; each row is read
 * again inside the transaction and removed only while it still hashes to its `importedHash` (an admin edit since
 * the plan keeps it). Country `urlSlug` and `mainPageSlug` come from `prelaunch/countries.json` of the source
 * directory; without that file both are left as stored, and an unreadable file fails the run.
 */
import { catalogVersionOf, type CatalogCountries, type CatalogSchedule } from '@time2fest/contracts';
import { CatalogChangedSchema, CountriesFileSchema, ScheduleFileSchema } from '@time2fest/contracts/schemas';
import type { Journal } from '../audit/ports';
import { BOOKKEEPING_FIELDS } from '../domain/audit/revert';
import { fromData, IMPORTED_FIELDS, NATURAL_KEYS, prelaunchOf, rowHash, type CatalogCollection, type PrelaunchCatalog, type SourceRow } from '../domain/catalog/fromData';
import { emptyDbRows, planImport, reportLines, type DbRows, type ImportPlan } from '../domain/catalog/importPlan';
import { bumpedMeta } from '../domain/catalog/version';
import type { EventPublisher } from '../events/ports';
import type { Clock } from '../ports';
import type { SiteVersionBump } from '../site/ports';
import type { CatalogImportStore, StoredCatalog } from './ports';
import { CATALOG_CHANGED_TOPIC } from './service';

export const IMPORT_ACTION = 'catalog.import';
/** The journal action of one row the import removed (SPEC-24 D6); revertible (`registries/revertHandlers.ts`). */
export const IMPORT_REMOVE_ACTION = 'catalog.import.remove';
export const SCHEDULE_FILE = 'schedule.json';
export const COUNTRIES_FILE = 'countries.json';

export interface CatalogImportPorts {
  store: CatalogImportStore;
  publisher: EventPublisher;
  journal: Journal;
  clock: Clock;
  /** The site snapshot's version grows with the `catalog.changed` of an apply (SPEC-08 AC-4, AC-9); absent → no bump. */
  siteVersion?: SiteVersionBump;
}

export interface ImportRun {
  apply: boolean;
  /** The parsed content of a source file; throws when it cannot be read. */
  readSource(file: string): unknown;
  /**
   * SPEC-22a [А7] (`ops season:new`): the source is a NEW season with this key. The run creates its season record
   * (the old one stays, for the old season's stamps, ratings and schedule) and writes a `catalog.season-new` row.
   */
  seasonKey?: string;
}

/** The journal action of a season created by `ops season:new` (AC-30). */
export const SEASON_NEW_ACTION = 'catalog.season-new';
const SEASON_KEY = /^\d{4}-\d{2}$/;

export interface ImportResult {
  code: 0 | 1;
  lines: string[];
  plan?: ImportPlan;
  /** Set when `apply` wrote the season: the catalog version after the run. */
  version?: string;
  published?: boolean;
}

const MAX_ISSUES = 20;

interface Checked<T> {
  ok: boolean;
  data?: T;
  lines: string[];
}

function check<T>(
  file: string,
  schema: {
    safeParse(v: unknown): { success: true; data: unknown } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } };
  },
  raw: unknown,
): Checked<T> {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return { ok: true, data: parsed.data as T, lines: [] };
  const lines = parsed.error.issues
    .slice(0, MAX_ISSUES)
    .map((i) => `${file}: ${i.path.map(String).join('.') || '(root)'}: ${i.message}`);
  return { ok: false, lines };
}

function project(collection: CatalogCollection, row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of IMPORTED_FIELDS[collection]) out[field] = row[field];
  return out;
}

function dbRowsOf(stored: StoredCatalog): DbRows {
  const db = emptyDbRows();
  for (const collection of Object.keys(NATURAL_KEYS) as CatalogCollection[]) {
    for (const row of stored[collection]) {
      db[collection].set(String(row[NATURAL_KEYS[collection]]), {
        id: String(row.id),
        importedHash: typeof row.importedHash === 'string' && row.importedHash ? row.importedHash : null,
        data: project(collection, row),
      });
    }
  }
  return db;
}

/** A stored row still holds what the import wrote: it has a hash and its fields still hash to it. */
function stillImported(collection: CatalogCollection, row: Record<string, unknown>): boolean {
  const hash = typeof row.importedHash === 'string' ? row.importedHash : '';
  return hash !== '' && rowHash(collection, project(collection, row)) === hash;
}

/** SPEC-24 optional slug fields: absent from a changed source row → cleared in the database. */
const CLEARED: Partial<Record<CatalogCollection, readonly string[]>> = { countries: ['urlSlug', 'mainPageSlug'], cities: ['pageSlug', 'regionId'] };

/** Country fields the prelaunch file owns; without that file they stay as stored. */
const PRELAUNCH_FIELDS = ['urlSlug', 'mainPageSlug'] as const;

/** Without the prelaunch file: each country row carries its stored `urlSlug` / `mainPageSlug`, so they stay untouched. */
function withStoredPrelaunch(rows: readonly SourceRow[], stored: StoredCatalog): SourceRow[] {
  const byIso = new Map(stored.countries.map((c) => [String(c.iso), c]));
  return rows.map((r) => {
    if (r.collection !== 'countries') return r;
    const own = byIso.get(r.key);
    const data: Record<string, unknown> = { ...r.data };
    for (const f of PRELAUNCH_FIELDS) {
      const v = own?.[f];
      if (typeof v === 'string' && v !== '') data[f] = v;
      else delete data[f];
    }
    return { ...r, data, hash: rowHash('countries', data) };
  });
}

export async function importCatalog(ports: CatalogImportPorts, run: ImportRun): Promise<ImportResult> {
  let scheduleRaw: unknown;
  let countriesRaw: unknown;
  try {
    scheduleRaw = run.readSource(SCHEDULE_FILE);
  } catch {
    return { code: 1, lines: [`${SCHEDULE_FILE}: cannot be read`] };
  }
  try {
    countriesRaw = run.readSource(COUNTRIES_FILE);
  } catch {
    return { code: 1, lines: [`${COUNTRIES_FILE}: cannot be read`] };
  }
  const schedule = check<CatalogSchedule>(SCHEDULE_FILE, ScheduleFileSchema, scheduleRaw);
  const countries = check<CatalogCountries>(COUNTRIES_FILE, CountriesFileSchema, countriesRaw);
  if (!schedule.ok || !countries.ok || !schedule.data || !countries.data) {
    return { code: 1, lines: [...schedule.lines, ...countries.lines] };
  }

  let prelaunch: PrelaunchCatalog | undefined;
  try {
    prelaunch = prelaunchOf(run.readSource);
  } catch (err) {
    return { code: 1, lines: [err instanceof Error ? err.message : String(err)] };
  }
  const source = fromData(schedule.data, countries.data, prelaunch?.urlSlugs, prelaunch?.mainCityIds);
  const stored = await ports.store.read();
  // SPEC-22a: only `ops season:new` (which checks EC-5) changes the season. A plain import whose source season differs
  // from the stored one is refused: an older source (a stale `data/schedule.json`) would carry the catalog back a
  // year, a newer one would skip the season:new checks (security review S2).
  const storedKey = stored.season?.key ?? '';
  if (run.seasonKey === undefined && stored.season && source.season.key !== storedKey) {
    const older = SEASON_KEY.test(storedKey) && SEASON_KEY.test(source.season.key) && source.season.key < storedKey;
    return {
      code: 1,
      lines: [
        older
          ? `${SCHEDULE_FILE}: season ${source.season.key} is older than the catalog season ${storedKey}`
          : `${SCHEDULE_FILE}: season ${source.season.key} differs from the catalog season ${storedKey}; a new season only via ops season:new`,
      ],
    };
  }
  const rows = prelaunch ? source.rows : withStoredPrelaunch(source.rows, stored);
  const plan = planImport(rows, dbRowsOf(stored));
  const lines = reportLines(plan);
  if (!run.apply) return { code: 0, lines: ['dry run: nothing is written', ...lines], plan };

  const tx = await ports.store.begin();
  try {
    for (const entry of plan.entries) {
      const data = { ...entry.row.data, importedHash: entry.row.hash };
      if (entry.group === 'add') {
        await ports.store.create(tx, entry.row.collection, data);
      } else if (entry.group === 'change' && entry.existingId) {
        // An optional slug the source no longer has is cleared (an update leaves absent fields as they are).
        for (const f of CLEARED[entry.row.collection] ?? []) if (!(f in data)) (data as Record<string, unknown>)[f] = null;
        await ports.store.update(tx, entry.row.collection, entry.existingId, data);
      } else if (entry.backfillHash && entry.existingId) {
        await ports.store.update(tx, entry.row.collection, entry.existingId, { importedHash: entry.row.hash }, { silent: true });
      }
    }
    const removed: typeof plan.removals = [];
    // Cities an event kept at this step still points at (events come first in `removals`).
    const stillReferenced = new Set<string>();
    for (const removal of plan.removals) {
      // Read again under a row lock: an admin edit (or delete) between the plan and this write keeps the row.
      const raw = await ports.store.lockRow(tx, removal.collection, removal.existingId);
      if (raw === null) continue;
      if (!stillImported(removal.collection, raw)) {
        plan.kept.push({ ...removal, reason: 'not-imported-or-edited' });
        if (removal.collection === 'events') stillReferenced.add(String(raw.cityId));
        continue;
      }
      if (removal.collection === 'cities' && stillReferenced.has(removal.key)) {
        plan.kept.push({ ...removal, reason: 'referenced' });
        continue;
      }
      removed.push(removal);
      const before = Object.fromEntries(Object.entries(raw).filter(([k]) => !BOOKKEEPING_FIELDS.has(k)));
      await ports.store.remove(tx, removal.collection, removal.existingId);
      await ports.journal.append(tx, {
        actor: { kind: 'system', id: 'import', label: 'import' },
        action: IMPORT_REMOVE_ACTION,
        target: { collection: removal.collection, id: removal.existingId },
        at: ports.clock.now(),
        before,
        // Not `null`: the undo checks that the row is still absent (`removed`), found by its natural key.
        after: { removed: true, key: removal.key },
        revertOf: null,
      });
    }
    plan.removals = removed;
    const changed = plan.counts.add + plan.counts.change + removed.length;
    let version: string | undefined;
    let published = false;
    const fresh = run.seasonKey !== undefined && stored.season?.key !== run.seasonKey;
    const season = fresh ? null : stored.season;
    if (changed > 0 || !season) {
      // The source's time, unless the catalog is already at or past it (an admin change bumped it): then one second on.
      const generatedAt =
        season && season.generatedAt >= source.season.generatedAt
          ? bumpedMeta(season, Date.parse(source.season.generatedAt)).generatedAt
          : source.season.generatedAt;
      await ports.store.writeSeason(tx, {
        ...(season ? { id: season.id } : {}),
        key: season?.key ?? run.seasonKey ?? source.season.key,
        generatedAt,
        tzdbVersion: source.season.tzdbVersion,
      });
      version = catalogVersionOf({ generatedAt, tzdbVersion: source.season.tzdbVersion });
      await ports.siteVersion?.bumpVersion(tx);
      await ports.publisher.publish(tx, CATALOG_CHANGED_TOPIC, CatalogChangedSchema.parse({ version, at: generatedAt }));
      published = true;
    }
    if (fresh) {
      await ports.journal.append(tx, {
        actor: { kind: 'system', id: 'import', label: 'ops season:new' },
        action: SEASON_NEW_ACTION,
        target: { collection: 'seasons', id: run.seasonKey! },
        at: ports.clock.now(),
        before: stored.season ? { key: stored.season.key } : null,
        after: { key: run.seasonKey!, ...plan.counts, remove: plan.removals.length },
        revertOf: null,
      });
    }
    await ports.journal.append(tx, {
      actor: { kind: 'system', id: 'import', label: 'import' },
      action: IMPORT_ACTION,
      target: { collection: 'catalog', id: 'import' },
      at: ports.clock.now(),
      before: null,
      after: { ...plan.counts, remove: plan.removals.length, ...(version ? { version } : {}) },
      revertOf: null,
    });
    await ports.store.commit(tx);
    return { code: 0, lines: ['applied', ...reportLines(plan)], plan, ...(version ? { version } : {}), published };
  } catch (err) {
    await ports.store.rollback(tx);
    return { code: 1, lines: [`import failed and was rolled back: ${err instanceof Error ? err.name : 'error'}`] };
  }
}

/**
 * Import plan (AC-75 … AC-77), ring 1: pure. Compares the rows of the data files with the rows in
 * the database and puts each into one of four groups.
 *
 * - `add`: not in the database.
 * - `change`: in the database, untouched by an admin, and the source differs.
 * - `same`: nothing to write (a row that equals the source but has no stored hash only gets its hash filled in).
 * - `skipped-admin-edited`: the row in the database no longer matches the hash stored at its last import.
 *
 * SPEC-24 (D6): besides the four groups, `removals` lists the stored cities and events that the data files
 * no longer have. Only a row the import wrote (it has a stored hash) and nobody edited since (its fields
 * still hash to that value) is removed; a city also stays while a remaining event or a zone's representative
 * city points at it. Every other absent row is listed in `kept` and left as it is. Order: events, then cities.
 */
import { rowHash, type CatalogCollection, type SourceRow } from './fromData';

export const PLAN_GROUPS = ['add', 'change', 'same', 'skipped-admin-edited'] as const;
export type PlanGroup = (typeof PLAN_GROUPS)[number];

/** A row as stored: its id, the hash kept at its last import and its fields. */
export interface DbRow {
  id: string;
  importedHash: string | null;
  data: Record<string, unknown>;
}

export type DbRows = Record<CatalogCollection, Map<string, DbRow>>;

export interface PlanEntry {
  group: PlanGroup;
  row: SourceRow;
  /** The id of the stored row (every group but `add`). */
  existingId?: string;
  /** The row equals the source but has no hash: write the hash, nothing else. */
  backfillHash?: true;
}

/** The collections whose rows the import may remove (SPEC-24 D6), in the order they are removed. */
export const REMOVABLE_COLLECTIONS = ['events', 'cities'] as const;
export type RemovableCollection = (typeof REMOVABLE_COLLECTIONS)[number];

/** A stored row absent from the data files. */
export interface AbsentEntry {
  collection: RemovableCollection;
  key: string;
  existingId: string;
  /** Why a row is kept: changed in the admin (or never imported), or still referenced. */
  reason?: 'not-imported-or-edited' | 'referenced';
}

export interface ImportPlan {
  entries: PlanEntry[];
  counts: Record<PlanGroup, number>;
  /** Rows to remove (imported, untouched, unreferenced), events first. */
  removals: AbsentEntry[];
  /** Absent rows that stay, with the reason. */
  kept: AbsentEntry[];
}

export function emptyDbRows(): DbRows {
  return {
    zones: new Map(),
    countries: new Map(),
    cities: new Map(),
    events: new Map(),
    traditions: new Map(),
  };
}

export function planImport(source: readonly SourceRow[], db: DbRows): ImportPlan {
  const entries: PlanEntry[] = [];
  const counts: Record<PlanGroup, number> = { add: 0, change: 0, same: 0, 'skipped-admin-edited': 0 };
  for (const row of source) {
    const stored = db[row.collection].get(row.key);
    const entry = decide(row, stored);
    counts[entry.group] += 1;
    entries.push(entry);
  }
  return { entries, counts, ...absentRows(source, db, entries) };
}

/** Imported by the import and unchanged since: the fields still hash to the stored hash. */
function untouchedImport(collection: CatalogCollection, stored: DbRow): boolean {
  return stored.importedHash !== null && rowHash(collection, stored.data) === stored.importedHash;
}

function absentRows(source: readonly SourceRow[], db: DbRows, entries: readonly PlanEntry[]): { removals: AbsentEntry[]; kept: AbsentEntry[] } {
  const inSource = new Set(source.map((r) => `${r.collection}/${r.key}`));
  const removals: AbsentEntry[] = [];
  const kept: AbsentEntry[] = [];

  // Events first: a city may go only when no remaining event points at it.
  const removedEvents = new Set<string>();
  for (const [key, stored] of db.events) {
    if (inSource.has(`events/${key}`)) continue;
    if (untouchedImport('events', stored)) {
      removals.push({ collection: 'events', key, existingId: stored.id });
      removedEvents.add(key);
    } else {
      kept.push({ collection: 'events', key, existingId: stored.id, reason: 'not-imported-or-edited' });
    }
  }
  const referenced = new Set<string>();
  for (const row of source) if (row.collection === 'events') referenced.add(String(row.data.cityId));
  for (const [key, stored] of db.events) if (!removedEvents.has(key)) referenced.add(String(stored.data.cityId));
  // The representative city each zone has after the import: the source's, unless the stored zone stays as it is.
  const written = new Set(entries.filter((e) => e.group !== 'skipped-admin-edited').map((e) => `${e.row.collection}/${e.row.key}`));
  for (const row of source) if (row.collection === 'zones' && written.has(`zones/${row.key}`)) referenced.add(String(row.data.representativeCityId));
  for (const [key, stored] of db.zones) if (!written.has(`zones/${key}`)) referenced.add(String(stored.data.representativeCityId));

  for (const [key, stored] of db.cities) {
    if (inSource.has(`cities/${key}`)) continue;
    if (!untouchedImport('cities', stored)) kept.push({ collection: 'cities', key, existingId: stored.id, reason: 'not-imported-or-edited' });
    else if (referenced.has(key)) kept.push({ collection: 'cities', key, existingId: stored.id, reason: 'referenced' });
    else removals.push({ collection: 'cities', key, existingId: stored.id });
  }
  return { removals, kept };
}

function decide(row: SourceRow, stored: DbRow | undefined): PlanEntry {
  if (!stored) return { group: 'add', row };
  const current = rowHash(row.collection, stored.data);
  if (current === row.hash) {
    return stored.importedHash === row.hash
      ? { group: 'same', row, existingId: stored.id }
      : { group: 'same', row, existingId: stored.id, backfillHash: true };
  }
  if (stored.importedHash === null || current !== stored.importedHash) {
    return { group: 'skipped-admin-edited', row, existingId: stored.id };
  }
  return { group: 'change', row, existingId: stored.id };
}

/** The report of a plan: the four groups, each with its record keys. */
export function reportLines(plan: ImportPlan): string[] {
  const titles: Record<PlanGroup, string> = {
    add: 'add',
    change: 'change',
    same: 'same',
    'skipped-admin-edited': 'skipped (changed in the admin)',
  };
  const lines: string[] = [];
  for (const group of PLAN_GROUPS) {
    const keys = plan.entries.filter((e) => e.group === group).map((e) => `${e.row.collection}/${e.row.key}`);
    lines.push(`${titles[group]}: ${keys.length}`);
    for (const key of keys) lines.push(`  ${key}`);
  }
  lines.push(`remove: ${plan.removals.length}`);
  for (const r of plan.removals) lines.push(`  ${r.collection}/${r.key}`);
  if (plan.kept.length > 0) {
    lines.push(`kept (absent from the data; changed in the admin, not imported or still referenced): ${plan.kept.length}`);
    for (const r of plan.kept) lines.push(`  ${r.collection}/${r.key} (${r.reason})`);
  }
  return lines;
}

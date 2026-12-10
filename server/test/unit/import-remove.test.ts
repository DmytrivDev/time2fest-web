// SPEC-24 W18, W19 (D6; AC-21, AC-34): the new catalog fields and the `remove` kind of the import plan.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fromData, rowHash, urlSlugsOf, type SourceRow } from '../../src/domain/catalog/fromData';
import { emptyDbRows, planImport, reportLines, type DbRows } from '../../src/domain/catalog/importPlan';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (name: string) => JSON.parse(readFileSync(path.join(serverDir, '../data', name), 'utf8'));
const urlSlugs = urlSlugsOf(read('prelaunch/countries.json'));
const source = fromData(read('schedule.json'), read('countries.json'), urlSlugs);
const find = (collection: SourceRow['collection'], key: string) => {
  const row = source.rows.find((r) => r.collection === collection && r.key === key);
  if (!row) throw new Error(`fixture: ${collection}/${key}`);
  return row;
};

/** The database as a finished import leaves it. */
function importedDb(rows: readonly SourceRow[] = source.rows): DbRows {
  const db = emptyDbRows();
  rows.forEach((row, i) => db[row.collection].set(row.key, { id: String(i + 1), importedHash: row.hash, data: { ...row.data } }));
  return db;
}

/** A row the import wrote earlier (stored hash = its own fields). */
function imported(db: DbRows, collection: SourceRow['collection'], id: string, data: Record<string, unknown>): void {
  db[collection].set(String(data[collection === 'cities' ? 'cityId' : collection === 'events' ? 'eventId' : 'zoneId']), {
    id,
    importedHash: rowHash(collection, data),
    data,
  });
}

const URUMQI = { cityId: 'urumqi', countryIso: 'CN', zoneId: 'utc+0600', name: { uk: 'Урумчі' }, celebrationType: 'public', mapPoint: { x: 0.7, y: 0.26 }, isCountryMain: false, sortIndex: 999 };
const URUMQI_EVENT = { eventId: 'evt_urumqi_2027', cityId: 'urumqi', zoneId: 'utc+0600', countryIso: 'CN', midnightUtc: '2026-12-31T18:00:00Z', isMainCelebration: false, type: 'public', popularity: 1, slot: 'midnight', sortIndex: 999 };

describe('catalog fields (W18, AC-21)', () => {
  it('country urlSlug from the prelaunch file, the slug when absent; none without the file', () => {
    expect(find('countries', 'AE').data).toMatchObject({ slug: 'oae', urlSlug: 'united-arab-emirates' });
    expect(fromData(read('schedule.json'), read('countries.json'), {}).rows.find((r) => r.key === 'AE')?.data.urlSlug).toBe('oae');
    expect(fromData(read('schedule.json'), read('countries.json')).rows.find((r) => r.key === 'AE')?.data).not.toHaveProperty('urlSlug');
    expect(urlSlugsOf({ countries: { XX: { urlSlug: 'Bad Slug' }, YY: { urlSlug: 'ok-1' } } })).toEqual({ YY: 'ok-1' });
    expect(urlSlugsOf(null)).toEqual({});
  });

  it('cities carry pageSlug and regionId, and they take part in the hash', () => {
    expect(find('cities', 'boston').data).toMatchObject({ pageSlug: 'new-england', regionId: 'new-england' });
    expect(find('cities', 'sydney').data).toMatchObject({ pageSlug: 'sydney' });
    expect(find('cities', 'melbourne').data).not.toHaveProperty('pageSlug');
    const boston = find('cities', 'boston');
    expect(rowHash('cities', { ...boston.data, pageSlug: 'other' })).not.toBe(boston.hash);
  });

  it('China has one zone and no Urumqi (AC-34)', () => {
    expect(find('countries', 'CN').data.zoneIds).toEqual(['utc+0800']);
    expect(source.rows.some((r) => r.key === 'urumqi' || r.key === 'evt_urumqi_2027')).toBe(false);
    expect(find('zones', 'utc+0600').data.representativeCityId).toBe('omsk');
  });
});

describe('import plan: remove (W19, D6)', () => {
  it('an imported, untouched city and event absent from the files are removed, event first', () => {
    const db = importedDb();
    imported(db, 'cities', 'c-urumqi', URUMQI);
    imported(db, 'events', 'e-urumqi', URUMQI_EVENT);
    const plan = planImport(source.rows, db);
    expect(plan.removals).toEqual([
      { collection: 'events', key: 'evt_urumqi_2027', existingId: 'e-urumqi' },
      { collection: 'cities', key: 'urumqi', existingId: 'c-urumqi' },
    ]);
    expect(plan.kept).toEqual([]);
    expect(plan.counts).toEqual({ add: 0, change: 0, same: source.rows.length, 'skipped-admin-edited': 0 });
    const lines = reportLines(plan);
    expect(lines).toContain('remove: 2');
    expect(lines).toContain('  cities/urumqi');
  });

  it('the old China rows change to one zone; utc+0600 moves its representative to omsk', () => {
    const db = importedDb();
    const cn = find('countries', 'CN');
    const zone = find('zones', 'utc+0600');
    const oldCn = { ...cn.data, zoneIds: ['utc+0800', 'utc+0600'] };
    db.countries.set('CN', { id: 'cn', importedHash: rowHash('countries', oldCn), data: oldCn });
    db.zones.set('utc+0600', { id: 'z6', importedHash: rowHash('zones', { ...zone.data, representativeCityId: 'urumqi' }), data: { ...zone.data, representativeCityId: 'urumqi' } });
    imported(db, 'cities', 'c-urumqi', URUMQI);
    imported(db, 'events', 'e-urumqi', URUMQI_EVENT);
    const plan = planImport(source.rows, db);
    const group = (key: string) => plan.entries.find((e) => e.row.key === key)?.group;
    expect(group('CN')).toBe('change');
    expect(group('utc+0600')).toBe('change');
    // The zone's representative is written to omsk in the same run, so Urumqi is no longer referenced.
    expect(plan.removals.map((r) => r.key)).toEqual(['evt_urumqi_2027', 'urumqi']);
  });

  it('a row edited in the admin or never imported stays (kept, not removed)', () => {
    const db = importedDb();
    db.cities.set('urumqi', { id: 'c1', importedHash: rowHash('cities', URUMQI), data: { ...URUMQI, name: { uk: 'Змінено' } } });
    db.events.set('evt_urumqi_2027', { id: 'e1', importedHash: null, data: { ...URUMQI_EVENT } });
    const plan = planImport(source.rows, db);
    expect(plan.removals).toEqual([]);
    expect(plan.kept).toEqual([
      { collection: 'events', key: 'evt_urumqi_2027', existingId: 'e1', reason: 'not-imported-or-edited' },
      { collection: 'cities', key: 'urumqi', existingId: 'c1', reason: 'not-imported-or-edited' },
    ]);
  });

  it('a city still referenced by a kept event or by a zone that stays is kept', () => {
    const db = importedDb();
    imported(db, 'cities', 'c1', URUMQI);
    db.events.set('evt_urumqi_2027', { id: 'e1', importedHash: null, data: { ...URUMQI_EVENT } });
    expect(planImport(source.rows, db).kept.find((r) => r.key === 'urumqi')?.reason).toBe('referenced');

    const db2 = importedDb();
    imported(db2, 'cities', 'c1', URUMQI);
    const zone = find('zones', 'utc+0600');
    // The zone was edited in the admin: it is skipped and keeps pointing at Urumqi.
    db2.zones.set('utc+0600', { id: 'z6', importedHash: zone.hash, data: { ...zone.data, representativeCityId: 'urumqi' } });
    const plan = planImport(source.rows, db2);
    expect(plan.entries.find((e) => e.row.key === 'utc+0600')?.group).toBe('skipped-admin-edited');
    expect(plan.removals).toEqual([]);
    expect(plan.kept.find((r) => r.key === 'urumqi')?.reason).toBe('referenced');
  });

  it('after the removal a second plan has nothing to do (idempotent)', () => {
    const plan = planImport(source.rows, importedDb());
    expect(plan.removals).toEqual([]);
    expect(plan.kept).toEqual([]);
    expect(plan.counts.add + plan.counts.change).toBe(0);
    expect(reportLines(plan)).toContain('remove: 0');
  });
});

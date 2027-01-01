/**
 * SPEC-22a P4 — season transition (`ops season:new`, [А7]) against the `_test` database with the real `data/` files:
 * - EC-5: inside the holiday window of the current season the command refuses and writes nothing;
 * - AC-30: the dry run reports and writes nothing; the real run creates season `2027-28` with the zones at the 2028
 *   midnights and the `_2028` events, writes the `catalog.season-new` journal row; the old season's stamps,
 *   achievements and rating votes stay readable under `2026-27`; the current season (where new ones go) is `2027-28`;
 *   a repeat run duplicates nothing; a stale `import catalog` of the old file is refused;
 * - AC-31: a pass bought between the holidays belongs to `2027-28` and is active on its night.
 * The catalog tables are emptied first and at the end (like `catalog-import`), then the base seed is put back.
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { Payload } from 'payload';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPayloadCatalogStore } from '../../src/adapters/payloadCatalog';
import { SEASON_NEW_ACTION } from '../../src/catalog/import';
import { newSeason } from '../../src/catalog/seasonNew';
import { payloadOf, seedStoreOf } from '../../src/container';
import { isActive, passSeason } from '../../src/domain/rights/passSeason';
import { seasonCtxOf } from '../../src/endpoints/deps';
import type { Deps } from '../../src/endpoints/types';
import { catalogImportPortsOf, importRegistry } from '../../src/registries/imports';
import { baseSeedRows, runSeed } from '../../src/seed/index';
import { IMPORT_CONTEXT, KINDS } from './catalog-helpers';
import { testDeps } from './helpers';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dataDir = path.join(serverDir, '../data');
const run = randomBytes(3).toString('hex');
const SUBJECT = `t22s-${run}`;
const OLD = '2026-27';
const NEW = '2027-28';
const IN_WINDOW = Date.parse('2027-01-01T06:00:00Z');
const FEB15 = Date.parse('2027-02-15T12:00:00Z');

describe('season transition (AC-30, AC-31, EC-5)', { timeout: 600_000 }, () => {
  let deps: Deps;
  let payload: Payload;
  let pool: pg.Pool;
  let now = FEB15;
  let tmp = '';
  const readSource = (dir: string) => (file: string) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const ports = async () => {
    const base = await catalogImportPortsOf(deps);
    return { ...base, clock: Object.assign(Object.create(deps.clock) as Deps['clock'], { now: () => now }) };
  };
  const season = (apply: boolean, at: number) => {
    now = at;
    return ports().then((p) => newSeason(p, { apply, year: '2028', readSource: readSource(tmp) }));
  };
  const count = async (collection: string, where?: Record<string, unknown>) =>
    (await payload.count({ collection: collection as never, overrideAccess: true, ...(where ? { where: where as never } : {}) })).totalDocs;
  const counts = async () => Object.fromEntries(await Promise.all([...KINDS, 'audit-log'].map(async (k) => [k, await count(k)])));
  const wipe = async () => {
    for (const kind of [...KINDS].reverse()) {
      await payload.delete({ collection: kind, where: { id: { exists: true } }, overrideAccess: true, context: { ...IMPORT_CONTEXT, t2fInternal: true } });
    }
  };
  const current = async () => (await createPayloadCatalogStore(payloadOf(deps)).read()).season?.key;

  beforeAll(async () => {
    deps = testDeps();
    payload = await payloadOf(deps)();
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 2 });
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 't2f-season-'));
    for (const f of ['schedule.json', 'countries.json']) fs.copyFileSync(path.join(dataDir, f), path.join(tmp, f));
    fs.mkdirSync(path.join(tmp, 'prelaunch'));
    fs.copyFileSync(path.join(dataDir, 'prelaunch', 'countries.json'), path.join(tmp, 'prelaunch', 'countries.json'));
    await wipe();
    const row = importRegistry.find((r) => r.key === 'catalog')!;
    expect((await row.run({ apply: true, deps, readSource: readSource(tmp) })).code).toBe(0);
    expect(await current()).toBe(OLD);
    // The old season's personal rows: a stamp, an achievement and a rating vote.
    await pool.query(
      `INSERT INTO stamps (subject_id, season, event_id, granted_at, presence_source, grant_kind, issued_at) VALUES ($1, $2, 'evt_kiritimati_2027', $3, 'tv', 'presence', $3)`,
      [SUBJECT, OLD, String(Date.parse('2026-12-31T10:00:20Z'))],
    );
    await pool.query(`INSERT INTO passport_achievements (subject_id, season, key, achieved_at) VALUES ($1, $2, $3, $4)`, [SUBJECT, OLD, `streak:${OLD}`, String(Date.parse('2026-12-31T11:00:00Z'))]);
    await pool.query(`INSERT INTO rating_votes (subject, season, event_id, stars, voted_at) VALUES ($1, $2, 'evt_kiritimati_2027', 5, $3)`, [SUBJECT, OLD, String(Date.parse('2026-12-31T10:10:00Z'))]);
  }, 600_000);

  afterAll(async () => {
    for (const t of ['stamps', 'passport_achievements']) await pool.query(`DELETE FROM ${t} WHERE subject_id = $1`, [SUBJECT]);
    await pool.query('DELETE FROM rating_votes WHERE subject = $1', [SUBJECT]);
    await pool.end();
    await wipe();
    await runSeed(seedStoreOf(deps), baseSeedRows());
    fs.rmSync(tmp, { recursive: true, force: true });
    await payload.destroy().catch(() => undefined);
  }, 600_000);

  it('EC-5: inside the current holiday window the command refuses and writes nothing', async () => {
    const before = await counts();
    const out = await season(true, IN_WINDOW);
    expect(out.code).toBe(2);
    expect(out.lines.join('\n')).toMatch(/holiday window of season 2026-27 is open until/);
    expect(await counts()).toEqual(before);
  });

  it('AC-30: the dry run reports add / change / remove and writes nothing', async () => {
    const before = await counts();
    const out = await season(false, FEB15);
    expect(out.code).toBe(0);
    const text = out.lines.join('\n');
    expect(text).toMatch(/dry run: nothing is written/);
    expect(text).toMatch(/season:new 2027-28 \(current 2026-27\)/);
    expect(await counts()).toEqual(before);
    expect(await current()).toBe(OLD);
  });

  it('AC-30: the real run creates the season, its zones and events, and a journal row; a repeat duplicates nothing', async () => {
    const eventsBefore = await count('events');
    // audit-log is not wiped between runs on a reused slot database: count this run's rows only.
    const journalBefore = await count('audit-log', { action: { equals: SEASON_NEW_ACTION } });
    const out = await season(true, FEB15);
    expect(out.code, out.lines.join('\n')).toBe(0);
    expect(await count('seasons')).toBe(2);
    expect(await current()).toBe(NEW);
    expect(await count('events')).toBe(eventsBefore);
    expect(await count('events', { eventId: { equals: 'evt_kiritimati_2028' } })).toBe(1);
    expect(await count('events', { eventId: { like: '_2027' } })).toBe(0);
    const zone = (await payload.find({ collection: 'zones' as never, where: { zoneId: { equals: 'utc+1400' } } as never, overrideAccess: true, depth: 0 })).docs[0] as unknown as { midnightUtc: string };
    expect(zone.midnightUtc).toBe('2027-12-31T10:00:00Z');
    expect(await count('audit-log', { action: { equals: SEASON_NEW_ACTION } })).toBe(journalBefore + 1);

    const before = await counts();
    const again = await season(true, FEB15);
    expect(again.code).toBe(0);
    expect(again.lines.join('\n')).toMatch(/already current; nothing to do/);
    expect(await counts()).toEqual(before);
  });

  it('AC-30: the old season stays readable; a stale import of the old file is refused', async () => {
    expect((await pool.query('SELECT event_id FROM stamps WHERE subject_id = $1 AND season = $2', [SUBJECT, OLD])).rows).toEqual([{ event_id: 'evt_kiritimati_2027' }]);
    expect((await pool.query('SELECT key FROM passport_achievements WHERE subject_id = $1 AND season = $2', [SUBJECT, OLD])).rows).toEqual([{ key: `streak:${OLD}` }]);
    expect((await pool.query('SELECT stars FROM rating_votes WHERE subject = $1 AND season = $2', [SUBJECT, OLD])).rows).toEqual([{ stars: 5 }]);
    expect(await count('seasons', { key: { equals: OLD } })).toBe(1);
    const row = importRegistry.find((r) => r.key === 'catalog')!;
    const before = await counts();
    const stale = await row.run({ apply: true, deps, readSource: readSource(tmp) });
    expect(stale.code).toBe(1);
    expect(stale.lines.join('\n')).toMatch(/season 2026-27 is older than the catalog season 2027-28/);
    expect(await counts()).toEqual(before);
  });

  it('AC-31: a pass bought between the holidays belongs to the new season and is active on its night', () => {
    const ctx = seasonCtxOf(deps);
    const key = passSeason(FEB15, ctx);
    expect(key).toBe(NEW);
    expect(isActive({ season: key }, Date.parse('2028-01-01T00:00:00Z'), ctx)).toBe(true);
    // Owner 2027-01-01: a first-season pass also covers the next New Year, and ends with it.
    const first = { season: passSeason(Date.parse('2026-12-20T00:00:00Z'), ctx) };
    expect(isActive(first, FEB15, ctx)).toBe(true);
    expect(isActive(first, Date.parse('2029-01-01T00:00:00Z'), ctx)).toBe(false);
  });
});

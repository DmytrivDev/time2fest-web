/**
 * SPEC-24 W19 (D6; AC-34, AC-35) against the `_test` database: the catalog imported from the data as it was before
 * (China with Urumqi in UTC+6), then from the current files. The import removes the Urumqi city and event (imported,
 * never edited), China keeps one zone, `utc+0600` gets Omsk as its representative; the dry run lists the removal and
 * writes nothing; each removal is a revertible journal row; a second import changes nothing. The catalog tables are
 * emptied first and last (the door of this suite, as `catalog-import.int.test.ts`).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Payload } from 'payload';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPayloadImportStore } from '../../src/adapters/payloadCatalog';
import { createPayloadJournal } from '../../src/adapters/payloadJournal';
import { importCatalog } from '../../src/catalog/import';
import { payloadOf } from '../../src/container';
import { eventsOf } from '../../src/endpoints/deps';
import { isRevertible } from '../../src/registries/revertHandlers';
import type { Deps } from '../../src/endpoints/types';
import { importRegistry } from '../../src/registries/imports';
import { IMPORT_CONTEXT, KINDS } from './catalog-helpers';
import { testDeps } from './helpers';
import { makeAdmin, personMark, removeAdmins, rest, sessionCookie } from './payload-rest';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dataDir = path.join(serverDir, '../data');
const row = importRegistry.find((r) => r.key === 'catalog');
const OWNER = 'catalog-remove-owner@example.com';
const PASSWORD = 'catalog-remove-password-1'; // check-secrets: allow test fake

type Json = Record<string, unknown>;
type Zone = { id: string; representativeCityId: string; countries: { iso: string; cities: Json[] }[] };
const URUMQI = {
  id: 'urumqi',
  name: { uk: 'Урумчі' },
  celebrationType: 'countdown-only',
  isCountryMain: true,
  mapPoint: { x: 0.7433, y: 0.2567 },
  events: [{ id: 'evt_urumqi_2027', midnightUtc: '2026-12-31T18:00:00Z', isMainCelebration: true, type: 'countdown-only', popularity: 70 }],
};

/** The data files as they were before SPEC-24 for China: Urumqi in UTC+6 and its zone's representative. */
function oldData(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't2f-import-remove-'));
  const schedule = JSON.parse(fs.readFileSync(path.join(dataDir, 'schedule.json'), 'utf8')) as { zones: Zone[] };
  const zone = schedule.zones.find((z) => z.id === 'utc+0600');
  if (!zone) throw new Error('fixture: utc+0600');
  zone.representativeCityId = 'urumqi';
  zone.countries.unshift({ iso: 'CN', cities: [URUMQI] });
  const countries = JSON.parse(fs.readFileSync(path.join(dataDir, 'countries.json'), 'utf8')) as { countries: Json[] };
  const cn = countries.countries.find((c) => c.iso === 'CN');
  if (!cn) throw new Error('fixture: CN');
  cn.zoneIds = ['utc+0800', 'utc+0600'];
  fs.writeFileSync(path.join(dir, 'schedule.json'), JSON.stringify(schedule));
  fs.writeFileSync(path.join(dir, 'countries.json'), JSON.stringify(countries));
  fs.mkdirSync(path.join(dir, 'prelaunch'));
  fs.copyFileSync(path.join(dataDir, 'prelaunch', 'countries.json'), path.join(dir, 'prelaunch', 'countries.json'));
  return dir;
}

describe('import catalog removes Urumqi (SPEC-24 W19)', { timeout: 300_000 }, () => {
  let deps: Deps;
  let payload: Payload;
  let owner: Record<string, string>;
  let oldDir = '';

  const reader = (dir: string) => (file: string) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const run = (apply: boolean, dir = dataDir) => {
    if (!row) throw new Error('registry: no catalog row');
    return row.run({ apply, deps, readSource: reader(dir) });
  };
  const one = async (collection: 'cities' | 'events' | 'countries' | 'zones', field: string, value: string) =>
    (await payload.find({ collection, where: { [field]: { equals: value } }, overrideAccess: true, depth: 0, limit: 1 })).docs[0] as Json | undefined;
  const removalRows = async () =>
    (
      await payload.find({ collection: 'audit-log', where: { action: { equals: 'catalog.import.remove' } }, sort: 'id', overrideAccess: true, depth: 0, pagination: false })
    ).docs as unknown as { id: number; revertible: boolean; target: { collection: string; ref: string }; before: Json; after: Json }[];
  const wipe = async () => {
    for (const kind of [...KINDS].reverse()) {
      await payload.delete({ collection: kind, where: { id: { exists: true } }, overrideAccess: true, context: { ...IMPORT_CONTEXT, t2fInternal: true } });
    }
  };

  beforeAll(async () => {
    deps = testDeps();
    payload = await payloadOf(deps)();
    await wipe();
    await makeAdmin(payload, OWNER, PASSWORD, 'owner');
    owner = { cookie: await sessionCookie(payload, OWNER, PASSWORD), ...personMark() };
    oldDir = oldData();
    const first = await run(true, oldDir);
    expect(first.code, first.lines.slice(0, 3).join('\n')).toBe(0);
  }, 300_000);

  afterAll(async () => {
    await wipe();
    await removeAdmins(payload, [OWNER]);
    if (oldDir) fs.rmSync(oldDir, { recursive: true, force: true });
  }, 300_000);

  it('the old import has Urumqi; the dry run lists its removal and writes nothing', async () => {
    expect(await one('cities', 'cityId', 'urumqi')).toBeDefined();
    const before = await removalRows();
    const dry = await run(false);
    expect(dry.code).toBe(0);
    expect(dry.plan?.removals.map((r) => `${r.collection}/${r.key}`)).toEqual(['events/evt_urumqi_2027', 'cities/urumqi']);
    const text = dry.lines.join('\n');
    expect(text).toContain('remove: 2');
    expect(text).toContain('cities/urumqi');
    expect(await one('cities', 'cityId', 'urumqi')).toBeDefined();
    expect(await one('events', 'eventId', 'evt_urumqi_2027')).toBeDefined();
    expect(await removalRows()).toEqual(before);
  });

  it('apply removes the city and the event; China has one zone; utc+0600 → omsk; one revertible journal row each', async () => {
    const res = await run(true);
    expect(res.code, res.lines.slice(0, 3).join('\n')).toBe(0);
    expect(res.published).toBe(true);
    expect(await one('cities', 'cityId', 'urumqi')).toBeUndefined();
    expect(await one('events', 'eventId', 'evt_urumqi_2027')).toBeUndefined();
    expect((await one('countries', 'iso', 'CN'))?.zoneIds).toEqual(['utc+0800']);
    expect((await one('countries', 'iso', 'CN'))?.urlSlug).toBe('china');
    expect((await one('zones', 'zoneId', 'utc+0600'))?.representativeCityId).toBe('omsk');
    const rows = await removalRows();
    expect(rows.map((r) => [r.target.collection, r.after])).toEqual([
      ['events', { removed: true, key: 'evt_urumqi_2027' }],
      ['cities', { removed: true, key: 'urumqi' }],
    ]);
    expect(rows.every((r) => r.revertible)).toBe(true);
    expect(rows[1]?.before).toMatchObject({ cityId: 'urumqi', countryIso: 'CN', zoneId: 'utc+0600' });
  });

  it('a second import changes nothing (idempotent)', async () => {
    const again = await run(true);
    expect(again.code).toBe(0);
    expect(again.plan?.removals).toEqual([]);
    expect(again.plan?.counts.add).toBe(0);
    expect(again.plan?.counts.change).toBe(0);
    expect(again.published).toBe(false);
  });

  it('undoing the event while its city is still removed is refused, nothing written', async () => {
    const event = (await removalRows()).find((r) => r.target.collection === 'events');
    const r = await rest('POST', `/audit-log/${event?.id}/revert`, { headers: owner });
    expect(r.status, await r.clone().text()).toBe(400);
    expect(await one('events', 'eventId', 'evt_urumqi_2027')).toBeUndefined();
  });

  it('the owner undoes the removal: city first, then the event; the restored rows are kept by the next import', async () => {
    const rows = await removalRows();
    const city = rows.find((r) => r.target.collection === 'cities');
    const event = rows.find((r) => r.target.collection === 'events');
    const r1 = await rest('POST', `/audit-log/${city?.id}/revert`, { headers: owner });
    expect(r1.status, await r1.clone().text()).toBe(200);
    const r2 = await rest('POST', `/audit-log/${event?.id}/revert`, { headers: owner });
    expect(r2.status, await r2.clone().text()).toBe(200);
    expect(await one('cities', 'cityId', 'urumqi')).toMatchObject({ zoneId: 'utc+0600', countryIso: 'CN' });
    expect(await one('events', 'eventId', 'evt_urumqi_2027')).toMatchObject({ cityId: 'urumqi' });
    expect((await one('cities', 'cityId', 'urumqi'))?.importedHash ?? null).toBeNull();
    // The restored rows are the owner's now (no hash): the data still drops them, the import keeps them.
    const dry = await run(false);
    expect(dry.plan?.removals).toEqual([]);
    expect(dry.plan?.kept.map((r) => [r.key, r.reason])).toEqual([
      ['evt_urumqi_2027', 'not-imported-or-edited'],
      ['urumqi', 'not-imported-or-edited'],
    ]);
  });

  it('an admin edit between the plan and the removal keeps the row (and its city)', async () => {
    // Imported again from the old data: the rows carry the import hash, so the current data would remove them.
    const back = await run(true, oldDir);
    expect(back.code, back.lines.slice(0, 3).join('\n')).toBe(0);
    expect((await run(false)).plan?.removals.map((r) => r.key)).toEqual(['evt_urumqi_2027', 'urumqi']);
    const before = await removalRows();
    const store = createPayloadImportStore(payloadOf(deps));
    const racing = {
      ...store,
      async lockRow(tx: Parameters<typeof store.lockRow>[0], collection: Parameters<typeof store.lockRow>[1], id: string) {
        if (collection === 'events') {
          // The owner's edit lands (and commits) after the plan, before the import locks the row.
          await payload.update({ collection: 'events', id, data: { popularity: 71 }, overrideAccess: true, depth: 0, context: { t2fInternal: true } });
        }
        return store.lockRow(tx, collection, id);
      },
    };
    const res = await importCatalog(
      { store: racing, publisher: eventsOf(deps).publisher, journal: createPayloadJournal(isRevertible), clock: deps.clock },
      { apply: true, readSource: reader(dataDir) },
    );
    expect(res.code, res.lines.slice(0, 3).join('\n')).toBe(0);
    expect(res.plan?.removals).toEqual([]);
    expect(res.plan?.kept.map((r) => [r.key, r.reason])).toEqual([
      ['evt_urumqi_2027', 'not-imported-or-edited'],
      ['urumqi', 'referenced'],
    ]);
    expect(await one('events', 'eventId', 'evt_urumqi_2027')).toMatchObject({ popularity: 71 });
    expect(await one('cities', 'cityId', 'urumqi')).toBeDefined();
    expect(await removalRows()).toEqual(before);
  });
});

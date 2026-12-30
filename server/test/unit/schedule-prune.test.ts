// SPEC-24 W20 (AC-32, AC-35): a stored schedule drops ids of events the catalog no longer has, on read and before
// the write; a US region is a place of its own (owner decision 2026-12-30).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fromData } from '../../src/domain/catalog/fromData';
import { pruneSchedule, scheduleCatalogFrom, scheduleEventIds, scheduleToggleResult, ZONE_SLOT_LIMIT } from '../../src/domain/rights/schedule';
import type { RightsDb, RightsQuery } from '../../src/rights/ports';
import { createScheduleService } from '../../src/rights/schedule';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (name: string) => JSON.parse(readFileSync(path.join(serverDir, '../data', name), 'utf8'));
const rows = fromData(read('schedule.json'), read('countries.json')).rows;
const stored = {
  events: rows.filter((r) => r.collection === 'events').map((r) => r.data),
  cities: rows.filter((r) => r.collection === 'cities').map((r) => r.data),
};
const cat = scheduleCatalogFrom(stored);
const eventOf = (cityId: string) => String(stored.events.find((e) => e.cityId === cityId)?.eventId);
const REMOVED = 'evt_urumqi_2027';

/** One profile row in memory behind the service's SQL. */
function memoryDb(initial: string[]): { db: RightsDb; schedule: () => string[] } {
  let schedule = [...initial];
  const q: RightsQuery = {
    async query<R extends Record<string, unknown>>(text: string, values?: readonly unknown[]) {
      if (text.startsWith('SELECT schedule')) return { rows: [{ schedule: [...schedule] }] as unknown as R[], rowCount: 1 };
      if (text.startsWith('UPDATE profiles')) schedule = [...(values?.[1] as string[])];
      return { rows: [] as R[], rowCount: 0 };
    },
  };
  return { db: { ...q, tx: (fn) => fn(q) }, schedule: () => schedule };
}

function service(initial: string[]) {
  const mem = memoryDb(initial);
  const svc = createScheduleService({ db: async () => mem.db, hasPass: async () => true, catalog: async () => cat, publish: async () => undefined });
  return { svc, schedule: mem.schedule };
}

describe('stored schedule pruning (AC-35)', () => {
  it('the removed Urumqi event is not in the catalog; pruning drops only unknown ids', () => {
    const known = scheduleEventIds(cat);
    expect(known.has(REMOVED)).toBe(false);
    const beijing = eventOf('beijing');
    expect(pruneSchedule([REMOVED, beijing], known)).toEqual([beijing]);
    expect(pruneSchedule([], known)).toEqual([]);
  });

  it('a toggle on a stored list with the removed id succeeds and drops it', async () => {
    const paris = eventOf('paris');
    const { svc, schedule } = service([REMOVED, eventOf('beijing')]);
    const res = await svc.toggle('s1', 'd1', paris);
    expect(res.ok).toBe(true);
    expect(schedule()).not.toContain(REMOVED);
    expect(schedule()).toEqual(expect.arrayContaining([eventOf('beijing'), paris]));
  });

  it('a new list with the removed id is still refused as unknown (AC-42 unchanged)', async () => {
    const { svc } = service([]);
    expect(await svc.set('s1', 'd1', [REMOVED])).toMatchObject({ ok: false, error: { code: 'validation', reason: 'invalid-input' } });
  });
});

describe('US regions are separate places of the schedule (owner decision 2026-12-30)', () => {
  const others = [...new Set(cat.zoneCountryIsos('utc-0500'))].filter((key) => !key.startsWith('US')).slice(0, ZONE_SLOT_LIMIT - 1);
  const otherEvents = others.map((iso) => String(cat.events.find((e) => e.zoneId === 'utc-0500' && e.countryIso === iso && !e.hidden)?.eventId));

  it('a region takes its own slot; the fifth place of the zone is refused', () => {
    const list = [eventOf('miami'), ...otherEvents];
    expect(scheduleToggleResult(list, eventOf('miami'), cat)).toBe('removed');
    expect(scheduleToggleResult(list, eventOf('boston'), cat)).toBe('full');
    expect(scheduleToggleResult(list.slice(0, 2), eventOf('boston'), cat)).toBe('added');
  });

  it('an old list (all US regions at once with three countries) is accepted and keeps the first region', async () => {
    const us = cat.events.filter((e) => e.zoneId === 'utc-0500' && e.countryIso === 'US').map((e) => e.eventId);
    expect(us.length).toBeGreaterThanOrEqual(5);
    const { svc, schedule } = service([]);
    expect(await svc.set('s1', 'd1', [...us, ...otherEvents])).toMatchObject({ ok: true });
    expect(schedule()).toEqual([us[0], ...otherEvents]);
  });

  it('replace: a region by its key, the whole country by its ISO', async () => {
    const list = [eventOf('new-york'), eventOf('miami')];
    const a = service(list);
    expect(await a.svc.replace('s1', 'd1', 'US@southeast', eventOf('boston'))).toMatchObject({ ok: true });
    expect(a.schedule()).toEqual([eventOf('new-york'), eventOf('boston')]);
    const b = service(list);
    expect(await b.svc.replace('s1', 'd1', 'US', otherEvents[0]!)).toMatchObject({ ok: true });
    expect(b.schedule()).toEqual([otherEvents[0]]);
    expect(await service(list).svc.replace('s1', 'd1', 'US@great-lakes', eventOf('boston'))).toMatchObject({ ok: false });
  });
});

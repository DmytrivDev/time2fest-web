// SPEC-24 W20 (AC-32, AC-35): a stored schedule drops ids of events the catalog no longer has, on read and before
// the write; the ≤4-countries rule counts countries, so two US events of one zone count once.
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

describe('US events of one zone count one country (AC-32)', () => {
  it('New York, Boston and Miami are one country of utc-0500; a fifth country is refused', () => {
    const us = ['new-york', 'boston', 'miami'].map(eventOf);
    expect(new Set(us.map((id) => cat.events.find((e) => e.eventId === id)?.zoneId))).toEqual(new Set(['utc-0500']));
    // Three other countries of the zone plus the US = the limit of four.
    const others = [...new Set(cat.zoneCountryIsos('utc-0500'))].filter((iso) => iso !== 'US').slice(0, ZONE_SLOT_LIMIT - 1);
    const otherEvents = others.map((iso) => String(cat.events.find((e) => e.zoneId === 'utc-0500' && e.countryIso === iso && !e.hidden)?.eventId));
    const list = [...us, ...otherEvents];
    expect(new Set(list.map((id) => cat.events.find((e) => e.eventId === id)?.countryIso)).size).toBe(ZONE_SLOT_LIMIT);
    // Another US event of the same zone is the same country: not "full".
    expect(scheduleToggleResult(list, eventOf('detroit'), cat)).not.toBe('full');
    const fifth = [...new Set(cat.zoneCountryIsos('utc-0500'))].find((iso) => iso !== 'US' && !others.includes(iso));
    const fifthEvent = String(cat.events.find((e) => e.zoneId === 'utc-0500' && e.countryIso === fifth)?.eventId);
    expect(scheduleToggleResult(list, fifthEvent, cat)).toBe('full');
  });

  it('PUT with all US events of a zone and three other countries is accepted', async () => {
    const us = cat.events.filter((e) => e.zoneId === 'utc-0500' && e.countryIso === 'US').map((e) => e.eventId);
    expect(us.length).toBeGreaterThanOrEqual(5);
    const others = [...new Set(cat.zoneCountryIsos('utc-0500'))].filter((iso) => iso !== 'US').slice(0, ZONE_SLOT_LIMIT - 1);
    const otherEvents = others.map((iso) => String(cat.events.find((e) => e.zoneId === 'utc-0500' && e.countryIso === iso && !e.hidden)?.eventId));
    const { svc } = service([]);
    expect(await svc.set('s1', 'd1', [...us, ...otherEvents])).toMatchObject({ ok: true });
  });
});

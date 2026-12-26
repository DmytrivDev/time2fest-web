/** SPEC-21b: `import chains` reads, compares and writes the camera's own city, and keeps the places of a country. */
import { describe, expect, it } from 'vitest';
import { LIVE_DEFAULTS } from '../../src/domain/live/config';
import { importChains, NO_PLACE_REASON, planChains, STREAMS_FILE, type ChainsImportPorts } from '../../src/live/import';
import type { ImportedSource, StoredImportSource } from '../../src/live/ports';
import { scheduleEvents } from '../helpers/scheduleEvents';

const city = (iso: string, en: string) => ({ key: `${iso}:${en.toLowerCase().replace(/ /g, '-')}`, name: { uk: en, en, es: en, fr: en } });
const HOUSTON = city('us', 'Houston');
const CAPE_TOWN = city('za', 'Cape Town');
const stored = (id: string, eventId: string, extra: Partial<StoredImportSource> = {}): StoredImportSource & { hidden?: boolean } => ({
  sourceId: id, eventId, platform: 'youtube', videoId: `v-${id}`, kind: 'webcam', name: `${id} name`, order: 1000, city: null, protected: false, ...extra,
});
const inFile = (id: string, extra: object = {}) => ({
  id, platform: 'youtube', videoId: `v-${id}`, url: 'https://example.test/', kind: 'webcam', title: { uk: `${id} name` }, order: 1000, status: 'live', embeddable: true, isLive: true, lastChecked: '2026-12-25T00:00:00Z', verified: false, ...extra,
});

/** Runs an apply over an in-memory table. */
async function apply(rows: StoredImportSource[], chains: { eventId: string; sources: object[] }[]) {
  const table = new Map<string, StoredImportSource & { hidden?: boolean; hiddenReason?: string | null }>(rows.map((r) => [r.sourceId, r]));
  let told: string[] = [];
  const write = async (_: unknown, s: ImportedSource) => void table.set(s.sourceId, { ...table.get(s.sourceId), ...s, protected: false });
  const ports = {
    live: {
      sources: async (f?: { eventIds?: readonly string[]; sourceIds?: readonly string[] }) => [...table.values()].filter((s) => (!f?.eventIds || f.eventIds.includes(s.eventId)) && (!f?.sourceIds || f.sourceIds.includes(s.sourceId))),
      inTransaction: async (_: unknown, fn: (tx: unknown) => Promise<unknown>) => fn({}),
      bumpVersion: async () => 1,
      editSource: async (_: unknown, id: string, edit: object) => void table.set(id, { ...(table.get(id) as StoredImportSource), ...edit }),
    },
    events: { events: async () => scheduleEvents() },
    sources: { read: async () => [...table.values()], add: write, change: write },
    publisher: { publish: async (_: unknown, __: unknown, p: { eventIds: string[] }) => void (told = p.eventIds) },
    journal: { append: async () => {} },
    clock: { now: () => 0 },
    cfg: LIVE_DEFAULTS,
  } as unknown as ChainsImportPorts;
  const run = () => importChains(ports, { apply: true, readSource: (f) => { if (f !== STREAMS_FILE) throw new Error('absent'); return { chains }; } });
  const result = await run();
  return { result, table, told, again: await run() };
}

describe('the city of an imported source', () => {
  it('a stored row without it is changed; one edited in the admin is not', () => {
    const row: ImportedSource = { ...stored('a', 'evt_johannesburg_2027'), city: CAPE_TOWN, status: 'live', startsAt: null, embeddable: true, lastChecked: null };
    expect(planChains([row], [stored('a', row.eventId)]).counts).toMatchObject({ change: 1 });
    expect(planChains([row], [stored('a', row.eventId, { city: CAPE_TOWN })]).counts).toMatchObject({ same: 1 });
    expect(planChains([row], [stored('a', row.eventId, { protected: true })]).counts).toMatchObject({ 'skipped-admin-edited': 1 });
  });

  it('a re-import writes it, and a second one changes nothing', async () => {
    const e = 'evt_johannesburg_2027';
    const { table, again } = await apply([stored('a', e)], [{ eventId: e, sources: [inFile('a', { city: CAPE_TOWN })] }]);
    expect(table.get('a')).toMatchObject({ city: CAPE_TOWN });
    expect(table.get('a')?.hidden).toBeUndefined();
    expect(again.plan?.counts).toMatchObject({ add: 0, change: 0, same: 1 });
  });

  it('a stored Houston camera of Dallas is hidden: the midnight has its three cities and more; a new one is left out', async () => {
    const e = 'evt_dallas_2027';
    const { table, again } = await apply([stored('a', e)], [{ eventId: e, sources: [inFile('a', { city: HOUSTON }), inFile('b', { city: HOUSTON, order: 1001 })] }]);
    expect(table.get('a')).toMatchObject({ city: HOUSTON, hidden: true, hiddenReason: NO_PLACE_REASON });
    expect(table.has('b')).toBe(false);
    expect(again.plan?.counts).toMatchObject({ add: 0, change: 0 });
  });

  it('cameras count for their own city: the two of another one leave the places of the event free', async () => {
    const e = 'evt_johannesburg_2027';
    const cams = [1, 2, 3].map((n) => inFile(`c${n}`, { city: CAPE_TOWN, order: 1000 + n }));
    const own = [1, 2, 3].map((n) => inFile(`o${n}`, { order: 1010 + n }));
    const { table } = await apply([], [{ eventId: e, sources: [...cams, ...own] }]);
    expect([...table.keys()].sort()).toEqual(['c1', 'c2', 'o1', 'o2']);
  });

  it('a third city beside the event’s own and two others is left out', async () => {
    const e = 'evt_johannesburg_2027';
    const sources = ['Cape Town', 'Durban', 'Pretoria'].map((n, i) => inFile(n.slice(0, 3), { city: city('za', n), order: 1000 + i }));
    expect([...(await apply([], [{ eventId: e, sources }])).table.keys()]).toEqual(['Cap', 'Dur']);
  });

  it('a source that moves to another event frees its place, and both events are told', async () => {
    const tv = { kind: 'tv', order: 500 };
    const { table, told } = await apply([stored('k', 'evt_jayapura_2027', tv)], [{ eventId: 'evt_jakarta_2027', sources: [inFile('k', tv)] }]);
    expect(table.get('k')).toMatchObject({ eventId: 'evt_jakarta_2027' });
    expect(told).toEqual(['evt_jakarta_2027', 'evt_jayapura_2027']);
  });
});

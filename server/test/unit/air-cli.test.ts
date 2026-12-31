/** `air pin|clear|status`: which country the home page plays (owner, 2026-12-31). */
import { describe, expect, it, vi } from 'vitest';
import type { CorrectionDeps } from '../../src/corrections/service';

const saved = vi.hoisted(() => ({ calls: [] as unknown[] }));
vi.mock('../../src/corrections/service', () => ({
  saveCorrection: async (_d: unknown, _t: unknown, request: { changes: object }) => {
    saved.calls.push(request);
    return { ok: true, value: { version: 1, eventIds: Object.keys(request.changes) } };
  },
}));
const { AIR_USAGE, runAir } = await import('../../src/cli/air');

const events = [
  { eventId: 'evt_suva', moment: 1, countryIso: 'FJ', zoneId: 'z12' },
  { eventId: 'evt_majuro', moment: 1, countryIso: 'MH', zoneId: 'z12' },
  { eventId: 'evt_sydney', moment: 2, countryIso: 'AU', zoneId: 'z11' },
  { eventId: 'evt_melbourne', moment: 2, countryIso: 'AU', zoneId: 'z11' },
  { eventId: 'evt_noumea', moment: 2, countryIso: 'NC', zoneId: 'z11' },
];
const pin = (eventId: string, version = 3, on = true) => ({ eventId, version, state: { isMainCelebration: on } });
const run = async (argv: string[], patches: ReturnType<typeof pin>[] = []) => {
  saved.calls.length = 0;
  const lines: string[] = [];
  const code = await runAir(argv, {} as CorrectionDeps, { allEvents: async () => events, allPatches: async () => patches }, null, (l) => lines.push(l));
  return { code, lines, calls: saved.calls };
};

describe('air', () => {
  it('pins an event and takes the pin off its midnight only', async () => {
    const r = await run(['pin', 'evt_majuro'], [pin('evt_suva'), pin('evt_sydney')]);
    expect(r.code).toBe(0);
    expect(r.calls).toEqual([
      { changes: { evt_suva: { isMainCelebration: null }, evt_majuro: { isMainCelebration: true } }, expectedVersions: { evt_suva: 3, evt_majuro: 0 }, confirmWarnings: true },
    ]);
  });
  it('clear takes all pins off; nothing pinned → nothing saved', async () => {
    expect((await run(['clear'], [pin('evt_suva'), pin('evt_sydney')])).calls).toHaveLength(1);
    expect((await run(['clear'])).calls).toHaveLength(0);
  });
  it('the usual main event of the country goes back together with the pin', async () => {
    const stored = [pin('evt_melbourne'), pin('evt_sydney', 3, false)];
    const back = { evt_melbourne: { isMainCelebration: null }, evt_sydney: { isMainCelebration: null } };
    expect((await run(['clear'], stored)).calls).toMatchObject([{ changes: back }]);
    expect((await run(['pin', 'evt_noumea'], stored)).calls).toMatchObject([{ changes: { ...back, evt_noumea: { isMainCelebration: true } } }]);
    expect((await run(['pin', 'evt_melbourne'], stored)).calls).toMatchObject([{ changes: { evt_melbourne: { isMainCelebration: true } } }]);
  });
  it('refuses an unknown event and a wrong command', async () => {
    expect(await run(['pin', 'evt_nowhere'])).toMatchObject({ code: 2, calls: [] });
    expect(await run(['pin'])).toMatchObject({ code: 2, lines: [AIR_USAGE] });
  });
});

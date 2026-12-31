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
  { eventId: 'evt_suva', moment: 1 },
  { eventId: 'evt_majuro', moment: 1 },
  { eventId: 'evt_sydney', moment: 2 },
];
const pin = (eventId: string, version = 3) => ({ eventId, version, state: { isMainCelebration: true } });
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
  it('refuses an unknown event and a wrong command', async () => {
    expect(await run(['pin', 'evt_nowhere'])).toMatchObject({ code: 2, calls: [] });
    expect(await run(['pin'])).toMatchObject({ code: 2, lines: [AIR_USAGE] });
  });
});

/**
 * `tsx src/cli/air.ts pin <eventId> | clear | status` - which country the home page plays (owner, 2026-12-31). Run by the
 * operator on the node at the owner's word. A pin is the event's correction `isMainCelebration: true`, saved through
 * `saveCorrection` (journalled, versioned, published to open pages at once); it holds for the event's own midnight only.
 * Pinning takes the pin off the other events of the same midnight; `clear` takes all pins off - the site chooses by itself.
 *
 * Exit codes: 0 done, 2 refused, 1 failed. No environment value and no error message is printed.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLocalReq } from 'payload';
import type { Payload } from 'payload';
import { saveCorrection, type CorrectionActor, type CorrectionDeps } from '../corrections/service';

const OPERATOR: CorrectionActor = { kind: 'system', id: 'operator', label: 'оператор' };
export const AIR_USAGE = 'usage: air pin <eventId> | clear | status';

type Reader = { allEvents(): Promise<{ eventId: string; moment: number; countryIso: string; zoneId: string }[]>; allPatches(): Promise<{ eventId: string; version: number; state: { isMainCelebration: boolean | null } }[]> };

export async function runAir(argv: readonly string[], deps: CorrectionDeps, reader: Reader, tx: unknown, out: (line: string) => void): Promise<number> {
  const [cmd, eventId] = argv;
  if (!(cmd === 'status' || cmd === 'clear' || (cmd === 'pin' && eventId))) {
    out(AIR_USAGE);
    return 2;
  }
  const [events, patches] = await Promise.all([reader.allEvents(), reader.allPatches()]);
  const pinned = patches.filter((p) => p.state.isMainCelebration === true).map((p) => p.eventId);
  if (cmd === 'status') {
    out(JSON.stringify({ pinned }));
    return 0;
  }
  const own = events.find((e) => e.eventId === eventId);
  if (cmd === 'pin' && !own) {
    out('air: unknown event');
    return 2;
  }
  // A pin inside a country also leaves `false` on that country's usual main event: it goes back together with the pin.
  const pair = (e: { countryIso: string; zoneId: string } | undefined) => (e ? `${e.countryIso}|${e.zoneId}` : '');
  const byId = new Map(events.map((e) => [e.eventId, e]));
  const changes: Record<string, { isMainCelebration: true | null }> = {};
  for (const { eventId: id, state } of patches) {
    if (id === eventId || state.isMainCelebration === null) continue;
    const e = byId.get(id);
    const release = cmd === 'clear' || (e?.moment === own?.moment && (state.isMainCelebration || pair(e) !== pair(own)));
    if (release) changes[id] = { isMainCelebration: null };
  }
  if (cmd === 'pin') changes[eventId as string] = { isMainCelebration: true };
  if (Object.keys(changes).length === 0) {
    out(JSON.stringify({ ok: true, changed: [] }));
    return 0;
  }
  const versions = new Map(patches.map((p) => [p.eventId, p.version]));
  const expectedVersions = Object.fromEntries(Object.keys(changes).map((id) => [id, versions.get(id) ?? 0]));
  const result = await saveCorrection(deps, tx as never, { changes, expectedVersions, confirmWarnings: true }, OPERATOR);
  out(JSON.stringify(result.ok ? { ok: true, changed: result.value.eventIds } : { ok: false, reason: result.reason }));
  return result.ok ? 0 : 2;
}

async function main(): Promise<number> {
  const [{ createDeps, payloadOf }, { correctionsOf }, { createPayloadCorrectionReader }] = await Promise.all([
    import('../container'),
    import('../endpoints/deps'),
    import('../adapters/payloadCorrections'),
  ]);
  const deps = createDeps(process.env);
  const getPayload = payloadOf(deps) as () => Promise<Payload>;
  const payload = await getPayload();
  return runAir(process.argv.slice(2), correctionsOf(deps), createPayloadCorrectionReader(getPayload), await createLocalReq({}, payload), (l) => console.log(l));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    () => {
      console.log('air: failed');
      process.exit(1);
    },
  );
}

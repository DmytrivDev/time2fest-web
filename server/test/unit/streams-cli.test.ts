/** `pnpm run streams` (SPEC-21b): arguments, refusals and the owner's word in the journal. */
import { describe, expect, it } from 'vitest';
import type { JournalEntry } from '../../src/audit/ports';
import { parseStreamsArgs, runStreams } from '../../src/cli/streams';
import type { SourcesDeps } from '../../src/live/sources';

const V = 'ndBNcbSdlQk';

describe('streams cli', () => {
  it('parses every command and refuses the rest', () => {
    const ok = (...a: string[]) => {
      const r = parseStreamsArgs(a);
      return r.ok ? r.command : null;
    };
    expect(ok('status')).toEqual({ cmd: 'status' });
    expect(ok('mode', 'off')).toEqual({ cmd: 'mode', mode: 'off' });
    expect(ok('decider', 'night')).toEqual({ cmd: 'decider', decider: 'night' });
    expect(parseStreamsArgs(['decider', 'claude']).ok).toBe(false);
    expect(ok('queue', '--all')).toEqual({ cmd: 'queue', all: true });
    expect(ok('approve', V, 'evt_new-york_2027')).toEqual({ cmd: 'approve', videoId: V, eventId: 'evt_new-york_2027' });
    expect(ok('reject', V, '--reason', 'not', 'ours')).toEqual({ cmd: 'reject', videoId: V, reason: 'not ours' });
    expect(ok('undo', V)).toEqual({ cmd: 'undo', videoId: V });
    expect(ok('add', V)).toEqual({ cmd: 'add', videoId: V });
    for (const bad of [[], ['mode'], ['mode', 'full'], ['approve', V], ['approve', 'x', 'e'], ['reject', V], ['undo', V, 'x'], ['wipe']]) expect(ok(...bad), bad.join(' ')).toBeNull();
  });

  it('the mode is written once with one journal row of the owner', async () => {
    let mode = 'review';
    const rows: JournalEntry[] = [];
    const sources = {
      streams: { mode: async () => mode, setMode: async (_tx: unknown, m: string) => void (mode = m) },
      live: { inTransaction: async (_o: unknown, fn: (tx: never) => unknown) => fn({} as never) },
      journal: { append: async (_tx: unknown, e: JournalEntry) => void rows.push(e) },
      clock: { now: () => 1 },
    } as unknown as SourcesDeps;
    const out: string[] = [];
    let closed = 0;
    const run = (...a: string[]) => runStreams(a, { out: (l) => out.push(l), err: (l) => out.push(l) }, async () => ({ sources, close: async () => void (closed += 1) }));
    expect(await run('mode', 'auto')).toBe(0);
    expect(await run('mode', 'auto')).toBe(0);
    expect(await run('mode', 'what')).toBe(2);
    expect(mode).toBe('auto');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'streams.mode', actor: { kind: 'owner', id: 'owner-word' }, before: { mode: 'review' }, after: { mode: 'auto' } });
    expect(closed).toBe(2);
  });
});

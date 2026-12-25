/**
 * `pnpm run streams <command>` (SPEC-21b): the stream search at the owner's word, run on the node by the main session or the
 * operator. Ring 4 entry point, no HTTP surface. Every change goes through the services of the admin slice «Джерела»: the
 * same transaction, one journal row (actor «слово власника»), the same one-step undo.
 *
 *   status                               the mode, today's quota, how many wait, are published and by whom
 *   mode auto | review | off             авто · ручний · стоп
 *   decider self | night                 who says yes to unknown channels: the owner alone · Claude too, at night
 *   queue [--all]                        what waits for a yes: New Year titles first; `--all` = every waiting video
 *   live                                 what is published now, event by event
 *   approve <videoId> <eventId>          the owner's yes
 *   reject <videoId> --reason <text>
 *   undo <videoId>                       takes a published video off; the autopilot never puts it back
 *   add <videoId> [<eventId>]            a link the owner gave
 * A Facebook live has the id `fb:<number>` here; it is added in the admin or by the search agent.
 *
 * Output: JSON lines. Exit codes: 0 done, 2 refused, 1 failed. No environment value and no error message is printed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STREAMS_DECIDERS, STREAMS_MODES, CANDIDATE_ID_PATTERN, VIDEO_ID_PATTERN, type StreamsDecider, type StreamsMode } from '@time2fest/contracts';
import type { Actor } from '../audit/ports';
import { isAbandoned, isNewYearTitle, seasonYearsOf } from '../domain/live/autopilot';
import { addCandidates, approveCandidate, rejectCandidate, setStreamsDecider, setStreamsMode, undoApproval, type SourcesDeps, type SourcesResult } from '../live/sources';
import { streamsView } from '../live/streamsView';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const STREAMS_USAGE =
  'usage: streams status | mode <auto|review|off> | decider <self|night> | queue [--all] | live | approve <videoId> <eventId> | reject <videoId> --reason <text> | undo <videoId> | add <videoId> [<eventId>]';
/** The owner's word carried out by the session; honest about not being a click in the admin. */
export const OWNER_WORD_ACTOR: Actor = Object.freeze({ kind: 'owner', id: 'owner-word', label: 'слово власника (сесія)' });
const EVENT_ID = /^[A-Za-z0-9_.:-]{1,128}$/;

export type StreamsCommand =
  | { cmd: 'status' }
  | { cmd: 'live' }
  | { cmd: 'mode'; mode: StreamsMode }
  | { cmd: 'decider'; decider: StreamsDecider }
  | { cmd: 'queue'; all: boolean }
  | { cmd: 'approve'; videoId: string; eventId: string }
  | { cmd: 'reject'; videoId: string; reason: string }
  | { cmd: 'undo'; videoId: string }
  | { cmd: 'add'; videoId: string; eventId?: string };

export function parseStreamsArgs(argv: readonly string[]): { ok: true; command: StreamsCommand } | { ok: false; message: string } {
  const bad = (why: string) => ({ ok: false as const, message: `streams: ${why}; ${STREAMS_USAGE}` });
  const [cmd, a, b, ...rest] = argv;
  if ((cmd === 'status' || cmd === 'live') && argv.length === 1) return { ok: true, command: { cmd } };
  if (cmd === 'mode') {
    const mode = STREAMS_MODES.find((m) => m === a);
    return mode && argv.length === 2 ? { ok: true, command: { cmd, mode } } : bad('unknown mode');
  }
  if (cmd === 'decider') {
    const decider = STREAMS_DECIDERS.find((d) => d === a);
    return decider && argv.length === 2 ? { ok: true, command: { cmd, decider } } : bad('unknown decider');
  }
  if (cmd === 'queue') return argv.length === 1 || (a === '--all' && argv.length === 2) ? { ok: true, command: { cmd, all: a === '--all' } } : bad('unknown argument');
  if (cmd !== 'approve' && cmd !== 'reject' && cmd !== 'undo' && cmd !== 'add') return bad('unknown command');
  if (a === undefined || !(cmd === 'add' ? VIDEO_ID_PATTERN : CANDIDATE_ID_PATTERN).test(a)) return bad('a videoId is 11 characters');
  if (cmd === 'undo') return argv.length === 2 ? { ok: true, command: { cmd, videoId: a } } : bad('unknown argument');
  if (cmd === 'reject') {
    const reason = rest.join(' ').trim();
    return b === '--reason' && reason ? { ok: true, command: { cmd, videoId: a, reason } } : bad('reject needs --reason <text>');
  }
  if (rest.length || (b !== undefined && !EVENT_ID.test(b))) return bad('unknown argument');
  if (cmd === 'add') return { ok: true, command: { cmd, videoId: a, ...(b ? { eventId: b } : {}) } };
  return b ? { ok: true, command: { cmd, videoId: a, eventId: b } } : bad('approve needs <eventId>');
}

export interface StreamsCliPorts {
  sources: SourcesDeps;
  close(): Promise<void>;
}
export interface StreamsCliIo {
  out(line: string): void;
  err(line: string): void;
}

async function report(d: SourcesDeps, command: Extract<StreamsCommand, { cmd: 'status' | 'live' | 'queue' }>): Promise<unknown[]> {
  const all = await d.streams.candidates();
  const waiting = all.filter((c) => c.state === 'new' || c.state === 'proposed');
  const published = all.filter((c) => c.state === 'approved' || c.state === 'active');
  const years = seasonYearsOf(await d.events.events());
  const now = d.clock.now();
  const newYear = (c: (typeof all)[number]) => isNewYearTitle(c.title, years) && !isAbandoned(c, now);
  if (command.cmd === 'status') {
    const view = await streamsView(d, {});
    return [
      {
        mode: view.mode,
        decider: await d.streams.decider(),
        youtube: d.youtube ? 'connected' : 'not-connected',
        channels: view.channels.filter((c) => c.state === 'watched' && !c.blacklisted).length,
        waiting: waiting.length,
        waitingNewYear: waiting.filter(newYear).length,
        published: published.length,
        publishedAuto: published.filter((c) => c.autoPublished).length,
        quota: Object.fromEntries(view.quota.map((q) => [q.cls, `${q.used}/${q.limit}`])),
      },
    ];
  }
  const ids = [...new Set([...waiting, ...published].map((c) => c.channelId).filter((id): id is string => id !== null))];
  const names = new Map((await d.streams.channels({ channelIds: ids })).map((c) => [c.channelId, c]));
  const row = (c: (typeof all)[number]) => ({
    videoId: c.videoId,
    title: c.title ?? null,
    channel: (c.channelId && names.get(c.channelId)?.name) || c.channelId,
    event: c.eventId ?? names.get(c.channelId ?? '')?.eventIds?.[0] ?? null,
    state: c.state,
    broadcast: c.liveBroadcastContent,
    start: c.scheduledStartTime ? new Date(c.scheduledStartTime).toISOString() : null,
    ...(c.autoPublished ? { auto: true } : {}),
    ...(c.evidenceUrl ? { evidence: c.evidenceUrl } : {}),
  });
  if (command.cmd === 'live') return published.sort((a, b) => ((a.eventId ?? '') < (b.eventId ?? '') ? -1 : 1)).map(row);
  const shown = command.all ? waiting : waiting.filter((c) => c.state === 'proposed' || newYear(c));
  return shown.sort((a, b) => (a.scheduledStartTime ?? Infinity) - (b.scheduledStartTime ?? Infinity)).map(row);
}

function change(d: SourcesDeps, c: Exclude<StreamsCommand, { cmd: 'status' | 'live' | 'queue' }>): Promise<SourcesResult<unknown>> {
  const actor = OWNER_WORD_ACTOR;
  switch (c.cmd) {
    case 'mode':
      return setStreamsMode(d, { mode: c.mode, actor });
    case 'decider':
      return setStreamsDecider(d, { decider: c.decider, actor });
    case 'approve':
      return approveCandidate(d, { videoId: c.videoId, eventId: c.eventId, actor });
    case 'reject':
      return rejectCandidate(d, { videoId: c.videoId, reason: c.reason, actor });
    case 'undo':
      return undoApproval(d, { videoId: c.videoId, actor });
    case 'add':
      return addCandidates(d, { videoIds: [c.videoId], origin: 'owner', actor, ...(c.eventId ? { eventId: c.eventId } : {}) });
  }
}

export async function runStreams(argv: readonly string[], io: StreamsCliIo, open: () => Promise<StreamsCliPorts>): Promise<number> {
  const parsed = parseStreamsArgs(argv);
  if (!parsed.ok) {
    io.err(parsed.message);
    return 2;
  }
  const { command } = parsed;
  const ports = await open();
  try {
    if (command.cmd === 'status' || command.cmd === 'live' || command.cmd === 'queue') {
      for (const line of await report(ports.sources, command)) io.out(JSON.stringify(line));
      return 0;
    }
    const result = await change(ports.sources, command);
    if (!result.ok) {
      io.err(`streams: refused (${result.code}${result.detail ? `: ${result.detail}` : ''})`);
      return 2;
    }
    io.out(JSON.stringify({ ok: true, value: result.value }));
    return 0;
  } finally {
    await ports.close();
  }
}

async function openPorts(): Promise<StreamsCliPorts> {
  const { createDeps, payloadOf, sourcesDepsOf } = await import('../container');
  const deps = createDeps(process.env);
  const payload = payloadOf(deps);
  return {
    sources: sourcesDepsOf(deps),
    close: () =>
      payload()
        .then((p) => p.destroy())
        .catch(() => undefined),
  };
}

async function main(): Promise<number> {
  const envFile = path.join(serverDir, '.env.local');
  if (process.env.DATABASE_URI === undefined && fs.existsSync(envFile)) process.loadEnvFile(envFile);
  return runStreams(process.argv.slice(2), { out: (l) => process.stdout.write(`${l}\n`), err: (l) => process.stderr.write(`${l}\n`) }, openPorts);
}

const isEntry = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  main().then(
    (code) => process.exit(code),
    (err: unknown) => {
      process.stderr.write(`streams: failed (${err instanceof Error ? err.name : 'error'})\n`);
      process.exit(1);
    },
  );
}

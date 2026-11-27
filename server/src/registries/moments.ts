/**
 * Moment-action registry (AC-62; SPEC-07 C5, AC-73): what the server does at season moments.
 * One row per action, sorted by `key`. A feature adds exactly ONE row:
 *
 *   { key: 'zone-greeting', capability: 'SPEC-15', kinds: ['zone-midnight'],
 *     late: { within: 300_000 }, run: async (group, ctx) => { … publish with group.consequenceId … } },
 *
 * The scheduler groups moments of one instant per action (one call per group), applies the late
 * rule and records exactly-once per (runEpoch, action, momentKey). `run` must be idempotent by
 * `group.consequenceId` and read time only from `group.now`. Presence windows (SPEC-14) are finalised by the 5 s
 * sampler ticker, not by a row here: a row at every `event-stamp` instant slowed the scheduler (p99 ~1 s vs ~0.25 s,
 * scheduler-a evidence, 2026-11-27). Rows: the run recorder (SPEC-07 W29, AC-73: `test` and `rehearsal` only); the chat
 * "met" messages (SPEC-15 [П-8], `chat-met`: light — cached catalog genders, at most one insert per room).
 */
import { processDeps } from '../adapters/processDeps';
import { createPayloadJournal } from '../adapters/payloadJournal';
import { createPayloadRunRecordStore } from '../adapters/payloadRunRecords';
import { createMetAction, type MetDeps } from '../chat/met';
import { createChatSystem } from '../chat/system';
import { realClock } from '../clock';
import { genderValue, type MetGender } from '../domain/chat/met';
import { appliesIn, assertActionRules } from '../domain/scheduler/plan';
import { catalogStoreOf, chatOf } from '../endpoints/deps';
import type { EnvClass } from '../platform/env';
import { assertRegistry } from '../platform/registry';
import type { MomentActionRow } from '../scheduler/ports';
import { createRunRecorder, type RunRecorderDeps } from '../scheduler/recorder';

export type { MomentActionRow };

let recorderDeps: Promise<RunRecorderDeps> | undefined;

/** The recorder's dependencies over the process deps, resolved once on its first run. */
function processRecorderDeps(): Promise<RunRecorderDeps> {
  recorderDeps ??= (async () => {
    const deps = await processDeps();
    // Like `registries/imports.ts`: the container is loaded lazily (it imports this registry).
    const { payloadOf } = await import('../container');
    const publisher = deps.realtime?.publisher;
    return { records: createPayloadRunRecordStore(payloadOf(deps)), real: realClock, ...(publisher ? { publisher } : {}) };
  })();
  recorderDeps.catch(() => {
    recorderDeps = undefined;
  });
  return recorderDeps;
}

/** Catalog genders are re-read at most this often (server time) by the "met" run. */
const MET_GENDERS_TTL_MS = 600_000;
let metDeps: Promise<MetDeps> | undefined;

/** The "met" run's dependencies over the process deps, resolved once on its first run. */
function processMetDeps(): Promise<MetDeps> {
  metDeps ??= (async () => {
    const deps = await processDeps();
    const [{ payloadOf }, { createLocalReq }, { isRevertible }] = await Promise.all([
      import('../container'),
      import('payload'),
      import('./revertHandlers'),
    ]);
    const chat = chatOf(deps);
    const journal = createPayloadJournal(isRevertible);
    let genders: { at: number; of: (iso: string) => MetGender } | undefined;
    return {
      system: createChatSystem({ db: chat.db, messages: chat.messages, publisher: chat.publisher, alarm: { raise: (a) => deps.alarm.raise(a) } }),
      async genderOf(now) {
        if (genders !== undefined && now >= genders.at && now - genders.at < MET_GENDERS_TTL_MS) return genders.of;
        const stored = await catalogStoreOf(deps).read();
        const map = new Map<string, MetGender>();
        for (const c of stored.countries) if (typeof c.iso === 'string') map.set(c.iso.toUpperCase(), genderValue(c.gender));
        genders = { at: now, of: (iso) => map.get(iso) ?? null };
        return genders.of;
      },
      faults: chat.faults,
      alarm: { raise: (a) => deps.alarm.raise(a) },
      async journal(action, ref, after, at) {
        const req = await createLocalReq({ context: { t2fTrusted: true, t2fInternal: true } }, await payloadOf(deps)());
        await journal.append(req, {
          actor: { kind: 'system', id: 'chat', label: 'chat' },
          action,
          target: { collection: 'chat_messages', id: ref },
          at,
          before: null,
          after,
          revertOf: null,
        });
      },
      log: deps.log,
    };
  })();
  metDeps.catch(() => {
    metDeps = undefined;
  });
  return metDeps;
}

export const momentsRegistry: readonly MomentActionRow[] = [
  createMetAction(processMetDeps),
  createRunRecorder(processRecorderDeps),
];

assertRegistry('moments', momentsRegistry, (r) => r.key);
assertActionRules(momentsRegistry);

/** The rows that exist in class `cls` (rows without `classes` exist everywhere). */
export function momentActionsFor(cls: EnvClass): readonly MomentActionRow[] {
  return momentsRegistry.filter((r) => appliesIn(r, cls));
}

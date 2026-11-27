/**
 * The "met" moment action (SPEC-15 [П-8]; AC-33, AC-34, EC-6, EC-7). One moments-registry row `chat-met` on
 * `event-stamp` (m + 15 s), `late: 'always'`: the scheduler calls it once per instant with every stamp of that
 * instant, so World gets ONE message with all countries of the moment. The run decides lateness itself: more than
 * 5 min late → one journal line and the `chat/system-skipped` alarm, nothing published (EC-7). Otherwise it
 * publishes through the system interface with deterministic ids, so a retry after a failure adds no message.
 *
 * Kept light (warning in `registries/moments.ts`): the catalog genders come from a cached lookup, at most one
 * insert per room, no per-subject read. Time only from `group.now` / `group.at`.
 */
import { metMessages, metTooLate, type MetGender } from '../domain/chat/met';
import type { Alarm, Logger } from '../ports';
import type { MomentActionGroup, MomentActionRow } from '../scheduler/ports';
import type { ChatFaultSwitch } from './faults';
import type { ChatSystem } from './system';

export const CHAT_MET_ACTION = 'chat-met';
/** Journal action of a skipped run. */
export const MET_SKIP_ACTION = 'chat.met-skipped';
/** Country rooms written concurrently (the rights pool is shared with sign-in). */
const MET_PARALLEL = 4;

export interface MetDeps {
  system: Pick<ChatSystem, 'publishSystem'>;
  /** The catalog gender lookup valid at server time `now` (cached by the caller). */
  genderOf(now: number): Promise<(iso: string) => MetGender>;
  faults: ChatFaultSwitch;
  alarm: Alarm;
  /** One journal line about the group (`ref` = consequence id). */
  journal(action: string, ref: string, after: Record<string, unknown>, at: number): Promise<void>;
  log: Logger;
}

export interface MetRunResult {
  skipped: boolean;
  /** Messages this call inserted (a retry of a done run inserts 0). */
  created: number;
  rooms: number;
}

/**
 * One run for one group. The `metFail` fault (tests) fails the run ONCE after the first room's message, then
 * clears itself, so the scheduler's retry (same group, same ids) completes the rest.
 */
export async function runMet(group: MomentActionGroup, deps: MetDeps): Promise<MetRunResult> {
  const eventIds = group.moments.flatMap((m) => (m.eventId ? [m.eventId] : []));
  if (metTooLate(group.lateMs)) {
    await deps.journal(MET_SKIP_ACTION, group.consequenceId, { action: group.action, at: group.at, lateMs: group.lateMs, eventIds }, group.now);
    deps.alarm.raise({ level: 'log', source: 'chat', code: 'chat/system-skipped', details: { kind: 'country-midnight', room: 'world' } });
    deps.log.info({ event: 'chat_met', result: 'skipped', lateMs: group.lateMs, moments: group.moments.length });
    return { skipped: true, created: 0, rooms: 0 };
  }
  const genderOf = await deps.genderOf(group.now);
  const messages = metMessages(group.at, group.moments, genderOf);
  let created = 0;
  const publish = async (m: (typeof messages)[number]) => {
    const { kind, ...payload } = m.system;
    const r = await deps.system.publishSystem({ room: m.room, kind, payload, id: m.id, createdAt: m.createdAt });
    if (r.created) created += 1;
  };
  const [world, ...countries] = messages;
  if (world !== undefined) await publish(world);
  if (deps.faults.get().metFail) {
    deps.faults.apply({ metFail: false });
    throw new Error('chat-met: injected failure');
  }
  // A few rooms at a time: ~45 rooms at one instant stay well under the scheduler's budget without taking the
  // shared rights pool from sign-in.
  for (let i = 0; i < countries.length; i += MET_PARALLEL) await Promise.all(countries.slice(i, i + MET_PARALLEL).map(publish));
  deps.log.info({ event: 'chat_met', result: 'ok', rooms: messages.length, created, lateMs: group.lateMs });
  return { skipped: false, created, rooms: messages.length };
}

/** The registry row; `depsOf` is resolved lazily on the first run (like the run recorder). */
export function createMetAction(depsOf: () => Promise<MetDeps>): MomentActionRow {
  return {
    key: CHAT_MET_ACTION,
    capability: 'SPEC-15',
    kinds: ['event-stamp'],
    late: 'always',
    async run(group) {
      await runMet(group, await depsOf());
    },
  };
}

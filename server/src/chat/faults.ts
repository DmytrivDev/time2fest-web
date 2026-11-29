/**
 * Injected chat faults (SPEC-15 [П-11]), application ring: a process-local switch read by the chat services. No
 * route writes it; in-process integration tests set it (and P10's doors may). Defaults: everything works.
 * - `dbWrite` — every write statement of the chat pool fails with `DependencyUnavailable('postgres')`.
 * - `publish` — the chat publisher treats every publish as failed (the message stays accepted, AC-21).
 * - `metFail` — read by the "met" run (P7).
 */
import { DependencyUnavailable } from '../ports';
import type { RightsDb, RightsQuery } from '../rights/ports';
import type { ChatFaults } from './ports';
import { processSingleton } from '../platform/singleton';

export interface ChatFaultSwitch {
  get(): Readonly<ChatFaults>;
  /** Applies the given fields; absent fields keep their value. */
  apply(patch: Partial<ChatFaults>): Readonly<ChatFaults>;
  reset(): void;
}

const initial = (): ChatFaults => ({ dbWrite: false, publish: false, metFail: false });

export function createChatFaults(): ChatFaultSwitch {
  let state = initial();
  return {
    get: () => state,
    apply(patch) {
      state = { ...state, ...patch };
      return state;
    },
    reset() {
      state = initial();
    },
  };
}

/** The process's switch. */
export const chatFaults: ChatFaultSwitch = processSingleton('chat.faults', createChatFaults);

const WRITE = /^\s*(INSERT|UPDATE|DELETE)\b/i;

function guard(q: RightsQuery, faults: ChatFaultSwitch): RightsQuery {
  return {
    query<R extends Record<string, unknown> = Record<string, unknown>>(text: string, values?: readonly unknown[]) {
      if (faults.get().dbWrite && WRITE.test(text)) return Promise.reject(new DependencyUnavailable('postgres'));
      return q.query<R>(text, values);
    },
  };
}

/** The chat's database handle with the `dbWrite` fault applied (also inside transactions). */
export function faultyChatDb(db: RightsDb, faults: ChatFaultSwitch): RightsDb {
  const outer = guard(db, faults);
  return {
    query: <R extends Record<string, unknown> = Record<string, unknown>>(text: string, values?: readonly unknown[]) => outer.query<R>(text, values),
    tx: (fn) => db.tx((inner) => fn(guard(inner, faults))),
  };
}

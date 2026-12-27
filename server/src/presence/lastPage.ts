/**
 * Which page a person was on when midnight struck, application ring. A beat in the window proves a visit, not a stay: a
 * walk over ten country pages in the last half minute leaves ten proofs. The page asks for its own stamp only while it is
 * open; the server's pass over unasked stamps (`stamps.sweep`) needs the same answer, so the events of the subject's LAST
 * beat at or before each midnight are kept in the fast store. One small write per beat of the window; a lost store loses
 * only the unasked stamps, never a claim.
 */
import type { FastStore } from '../ports';
import { PRESENCE_KEY_TTL_MS } from './intake';

export interface LastPage {
  /** The events of a beat received at or before `momentMs`; never throws. */
  note(season: string, momentMs: number, subjectId: string, eventIds: readonly string[]): Promise<void>;
  /** Whether the last page before `momentMs` showed `eventId`. Rejects when the fast store cannot be read. */
  had(season: string, momentMs: number, subjectId: string, eventId: string): Promise<boolean>;
}

const keyOf = (season: string, momentMs: number, subjectId: string): string => `pr:last:${season}:${momentMs}:${subjectId}`;

export function createLastPage(fast: () => FastStore): LastPage {
  return {
    async note(season, momentMs, subjectId, eventIds) {
      try {
        await fast().set(keyOf(season, momentMs, subjectId), eventIds.join('\n'), PRESENCE_KEY_TTL_MS);
      } catch {
        // The proof itself is safe without it.
      }
    },
    async had(season, momentMs, subjectId, eventId) {
      const v = await fast().get(keyOf(season, momentMs, subjectId));
      return v !== null && v.split('\n').includes(eventId);
    },
  };
}

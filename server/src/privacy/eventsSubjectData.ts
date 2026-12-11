/**
 * Subject data of the internal event outbox (SPEC-20 W2, [А2]; AC-20, AC-22 … AC-24, S15-09): the row `events` of
 * `registries/subjectData.ts`. Events such as `chat.reply` (`toSubject`/`fromSubject`), `passport.*`, `session` and the
 * payment events carry subject ids in their payload; the outbox keeps them 14 days (`privacy/retention.ts`).
 * - export: nothing — the outbox is a technical log, not data the subject gave us (an empty list never keeps a guest);
 * - erase = anonymise: every occurrence of the subject id in a payload becomes `erased`; topic, version and id stay.
 *   Events younger than `IN_DELIVERY_MS` are left alone: they may still be on their way to subscribers (delivery takes
 *   ≤ 2 s, AC-40 SPEC-02), which must see the real id (an `erased` event published by the erase itself, for one). They
 *   carry only an id the erase has unlinked from everything else and leave with the outbox's 14 days.
 * The cut-off is on the server clock (`committed_at` is written from it), so a test clock moved forward still works.
 */
import type { SubjectDataHandler } from '../platform/subjectData';
import type { RightsDb } from '../rights/ports';

export const EVENTS_CAPABILITY = 'events';
export const ERASED_SUBJECT = 'erased';
/** Events this young may still be in delivery (≤ 2 s); a wide margin. */
export const IN_DELIVERY_MS = 60_000;

export interface EventsSubjectErase {
  /** Outbox rows whose payload no longer names the subject. */
  events: number;
}

export interface EventsSubjectDataPorts {
  db: RightsDb;
  /** The server clock (`committed_at` is written from it). */
  now(): number;
}

/** A subject id is a UUID or a test id: no quote, backslash or other JSON-significant character. */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_:.-]{2,}$/;

export async function eraseSubjectEvents(ports: EventsSubjectDataPorts, subjectId: string): Promise<EventsSubjectErase> {
  if (!SAFE_ID.test(subjectId)) throw new Error('events: refusing to redact an unsafe subject id');
  // The id is matched as a whole JSON string value (`"<id>"`), so a longer id that merely contains it stays intact.
  const quoted = JSON.stringify(subjectId);
  const res = await ports.db.query(
    `UPDATE internal_events SET payload = replace(payload::text, $1, $2)::jsonb
      WHERE strpos(payload::text, $1) > 0 AND committed_at < $3`,
    [quoted, JSON.stringify(ERASED_SUBJECT), new Date(ports.now() - IN_DELIVERY_MS)],
  );
  return { events: res.rowCount ?? 0 };
}

export function createEventsSubjectData(ports: () => Promise<EventsSubjectDataPorts>): SubjectDataHandler & { retention: string; description: string } {
  return {
    capability: EVENTS_CAPABILITY,
    retention: '14 days',
    description:
      'Internal event outbox (`internal_events`): payloads of some topics carry subject ids (`chat.reply`, `passport.*`, `session`, payments). Export: nothing. Erase/anonymise: the id becomes `erased` in every payload older than 60 s. Rows older than 14 days are deleted by `privacy-retention`, the latest of each topic kept.',
    export: async () => [],
    erase: async (id) => eraseSubjectEvents(await ports(), id),
    anonymise: async (id) => eraseSubjectEvents(await ports(), id),
  };
}

/**
 * Hold rules of the chat (SPEC-16 [П-3]; AC-5, AC-6, AC-10, AC-13, EC-2, EC-3), ring 1: pure. A held message is decided
 * exactly once; every later event is ignored. The application applies a `decide` step with one conditional UPDATE
 * (`moderation='held' AND decided_at IS NULL AND deleted_at IS NULL`), so the rule here and the database gate agree.
 */

/** A held message of a new author with no verdict this long after `held_at` is decided by the fallback filter (AC-10). */
export const HOLD_FALLBACK_MS = 5_000;

export type HoldModeration = 'ok' | 'hidden' | 'held';

/** What a decision needs to know about the stored row. */
export interface HoldRow {
  moderation: HoldModeration;
  decidedAt: number | null;
  deleted: boolean;
  /** The row has an owner queue item (a `review` verdict): it waits for the owner, never for the fallback. */
  queued: boolean;
}

export type HoldEvent =
  | { kind: 'verdict'; outcome: 'allow' | 'block' | 'review' }
  | { kind: 'fallback'; outcome: 'allow' | 'block' }
  | { kind: 'review-timeout' }
  | { kind: 'owner'; action: 'restore' | 'hide' }
  | { kind: 'author-remove' };

export type HoldStep =
  | { kind: 'ignore' }
  /** `ok` = release (createdAt = now, publish); `hidden` = never published. */
  | { kind: 'decide'; outcome: 'ok' | 'hidden' }
  /** Stays held; an owner queue item `kind:'held'` is created (AC-9). */
  | { kind: 'queue' }
  /** The author deletes it: no room event, the queue item goes, later decisions are ignored (AC-13, EC-2). */
  | { kind: 'remove' };

const IGNORE: HoldStep = { kind: 'ignore' };

/** The next step of a held row for one event; anything not undecided-and-held is ignored (EC-2, EC-3). */
export function holdDecision(row: HoldRow, event: HoldEvent): HoldStep {
  if (row.moderation !== 'held' || row.decidedAt !== null || row.deleted) return IGNORE;
  switch (event.kind) {
    case 'verdict':
      if (row.queued) return IGNORE;
      if (event.outcome === 'allow') return { kind: 'decide', outcome: 'ok' };
      if (event.outcome === 'block') return { kind: 'decide', outcome: 'hidden' };
      return { kind: 'queue' };
    case 'fallback':
      // A row in review waits for the owner (or the review timeout), not for the filter.
      if (row.queued) return IGNORE;
      return { kind: 'decide', outcome: event.outcome === 'allow' ? 'ok' : 'hidden' };
    case 'review-timeout':
      return row.queued ? { kind: 'decide', outcome: 'hidden' } : IGNORE;
    case 'owner':
      return { kind: 'decide', outcome: event.action === 'restore' ? 'ok' : 'hidden' };
    case 'author-remove':
      return { kind: 'remove' };
  }
}

/** [А2]: fewer than `newAuthorMessages` messages with `moderation='ok'` across all rooms. */
export function isNewAuthor(okCount: number, newAuthorMessages: number): boolean {
  return okCount < newAuthorMessages;
}

/** [А2]: new authors are held in every room while unattended, otherwise only in the listed rooms (default `world`). */
export function holdsNewAuthors(room: string, unattended: boolean, holdNewAuthorsRooms: readonly string[]): boolean {
  return unattended || holdNewAuthorsRooms.includes(room);
}

/** [А3] trusted path: the verdict before the insert decides the stored state. */
export function trustedModeration(outcome: 'allow' | 'block' | 'review'): HoldModeration {
  if (outcome === 'allow') return 'ok';
  if (outcome === 'block') return 'hidden';
  return 'held';
}

/** Whether the fallback may decide a held row now (AC-10): no verdict for `HOLD_FALLBACK_MS` since it was held. */
export function fallbackDue(heldAt: number | null, now: number): boolean {
  return heldAt !== null && now - heldAt >= HOLD_FALLBACK_MS;
}

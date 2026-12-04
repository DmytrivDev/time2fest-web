/**
 * SPEC-19 rating ports (W43): the storage, the stamp check, the catalog view and the clock the vote service works over.
 * The service never imports an adapter; `ratingOf` in `endpoints/deps.ts` builds the real ones.
 */
import type { Stars } from '@time2fest/contracts';

/** What the rating needs of the catalog: the season, the close time and the events that carry a vote. */
export interface RatingCatalogView {
  /** Season key (`2026-27`); empty when the catalog has no season. */
  season: string;
  /** `ratingCloseAt` of the season (12 h after the last midnight); `NaN` when no zone is known. */
  closeAt: number;
  /** Events of the season by id: the effective midnight and the «rateable» flag (`isRateableEvent`). */
  events: ReadonlyMap<string, { midnightMs: number; rateable: boolean }>;
}

export interface RatingTotalsRow {
  eventId: string;
  votes: number;
  /** Sum of stars. */
  sum: number;
}

export interface RatingExport {
  votes: { season: string; eventId: string; stars: number; votedAt: number }[];
}

export interface RatingStore {
  /** One vote per (subject, season, event): a repeat replaces the row; marks the season dirty for the snapshot. */
  upsertVote(subject: string, season: string, eventId: string, stars: Stars, now: number): Promise<void>;
  totals(season: string): Promise<RatingTotalsRow[]>;
  mine(subject: string, season: string): Promise<Record<string, Stars>>;
  /** Moves the guest's votes to the account, the later vote wins per event; returns the number of guest rows moved. */
  mergeInto(from: string, to: string, now: number): Promise<number>;
  exportFor(subject: string): Promise<RatingExport>;
  /** Deletes the subject's votes and marks their seasons dirty (the next snapshot is without them). */
  eraseFor(subject: string, now: number): Promise<{ votes: number }>;
}

export interface RatingClock {
  now(): number;
}

export interface RatingLog {
  info(fields: Record<string, unknown>): void;
}

/** The season's snapshot state (`rating_state`, A19-24): read and written by the snapshot runner only through this port. */
export interface RatingStateRow {
  dirtySince: number | null;
  lastPublishAt: number | null;
  leaderEvent: string | null;
  leaderMsgAt: number | null;
}

export interface RatingStateStore {
  /**
   * Under a row lock of the season: when it is dirty and the last publication is at least `everyMs` old, clears the
   * flag and stamps `lastPublishAt = now`. Returns the row as read (before the change) and whether it was claimed.
   */
  claim(season: string, now: number, everyMs: number): Promise<{ claimed: boolean; row: RatingStateRow | undefined }>;
  /** Undoes a claim whose publication failed: the flag comes back (unless set again since) and `lastPublishAt` too. */
  restore(season: string, row: RatingStateRow): Promise<void>;
  /** Sets the flag when it is clear (a change the last publication may have missed). */
  markDirty(season: string, now: number): Promise<void>;
  /**
   * Takes the leader message atomically: sets `leaderEvent = eventId, leaderMsgAt = now` only when the leader differs
   * and the last message is at least `everyMs` old (or the clock moved back). True = this caller announces.
   */
  claimLeader(season: string, eventId: string, now: number, everyMs: number): Promise<boolean>;
  /** Undoes `claimLeader(…, now)` whose message was not posted (only while the row still carries that claim). */
  restoreLeader(season: string, prev: Pick<RatingStateRow, 'leaderEvent' | 'leaderMsgAt'>, claimedAt: number): Promise<void>;
}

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

/**
 * SPEC-19 notifications ports (W7): the storage, the publisher and the clock the service works over. The service
 * never imports an adapter; `notificationsOf` in `endpoints/deps.ts` builds the real ones from the deps.
 */
import type { Notif, NotifEvent, NotifKind, NotifParamsByKind, NotifReadTarget, NotifSettings } from '@time2fest/contracts';

/** A notification to create: the stored `Notif` without `read`, plus its season (also the second segment of `id`). */
export type NewNotif = {
  [K in NotifKind]: { id: string; kind: K; season: string; params: NotifParamsByKind[K]; href: string; flag?: string; createdAt: number };
}[NotifKind];

export interface NotifExport {
  items: Notif[];
  settings: NotifSettings | null;
}

export interface NotificationsStore {
  /** `INSERT ... ON CONFLICT DO NOTHING`: `true` only when a row was inserted. */
  insertIfAbsent(subject: string, item: NewNotif): Promise<boolean>;
  /** Bulk keyed insert (up to 1 000 rows per statement); returns the rows that were really inserted. */
  createMany(rows: readonly { subject: string; item: NewNotif }[]): Promise<{ subject: string; id: string }[]>;
  /** The `max` newest items, newest first. */
  list(subject: string, max: number): Promise<Notif[]>;
  /** Marks read (own rows only); returns the keys that changed. */
  markRead(subject: string, target: NotifReadTarget, now: number): Promise<string[]>;
  /** The stored settings, or `null` when the subject never changed them. */
  getSettings(subject: string): Promise<NotifSettings | null>;
  putSettings(subject: string, settings: NotifSettings, now: number): Promise<void>;
  /** Moves the guest's rows and settings to the account (union by key, read in either, A14); returns the number of rows moved. */
  mergeInto(from: string, to: string, now: number): Promise<number>;
  exportFor(subject: string): Promise<NotifExport>;
  eraseFor(subject: string): Promise<{ items: number; settings: number }>;
}

export interface NotifPublisher {
  /** Best effort: never throws. */
  publish(subject: string, event: NotifEvent): Promise<void>;
}

export interface NotifClock {
  now(): number;
}

export interface NotifLog {
  info(fields: Record<string, unknown>): void;
}

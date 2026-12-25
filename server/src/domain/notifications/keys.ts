/**
 * SPEC-19 W5 (AC-9, [А3]): the stable key of a notification = `Notif.id`. Every key carries the season, so the
 * same event in a later season is a new item; a repeat of a key never makes a second row. Pure: the season is passed
 * in (never read from a clock here).
 */
import type { GoalWhat, NotifStreamClass, PayChange } from '@time2fest/contracts';

export const notifKeys = {
  live: (season: string, eventId: string): string => `live:${season}:${eventId}`,
  /** One item per event and class: a stream that drops and comes back, or another in its place, is not a second one. */
  stream: (season: string, eventId: string, cls: NotifStreamClass): string => `stream:${season}:${eventId}:${cls}`,
  stamp: (season: string, eventId: string): string => `stamp:${season}:${eventId}`,
  reply: (season: string, messageId: string): string => `reply:${season}:${messageId}`,
  goal: (season: string, what: GoalWhat, count: number): string => `goal:${season}:${what}:${count}`,
  streak: (season: string, count: number): string => `streak:${season}:${count}`,
  pay: (season: string, orderId: string, change: PayChange): string => `pay:${season}:${orderId}:${change}`,
  account: (season: string): string => `account:${season}:setup`,
} as const;

/** The kind a stored key belongs to (its first segment), or `null` for a malformed key. */
export function kindOfKey(key: string): string | null {
  const i = key.indexOf(':');
  return i > 0 ? key.slice(0, i) : null;
}

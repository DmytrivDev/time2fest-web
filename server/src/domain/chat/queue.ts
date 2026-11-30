/**
 * The owner moderation queue of the chat (SPEC-16 [П-7]; AC-11, AC-31, AC-32), ring 1: pure, `now` injected.
 * - order: `reporters` desc, then `lastAt` desc (then the id, so equal items keep one order);
 * - open = `open` or `auto-hidden` ([А17]: an auto-hidden item stays in the list until the owner acts);
 * - `queueStep`: what an owner action does to the item and its message; any action on a closed item is a no-op;
 * - `reviewDue`: a held `review` item not handled for `reviewHoldMinutes` is hidden (AC-11, OQ-4);
 * - `projectItem`: the owner's view of an item — never the reporters' or the author's ids (AC-31).
 */
import type { ChatQueueAction } from '@time2fest/contracts';

export type QueueKind = 'report' | 'held';
export type QueueState = 'open' | 'auto-hidden' | 'closed';
export type QueueModeration = 'ok' | 'held' | 'hidden';

/** The owner list holds at most this many items. */
export const QUEUE_LIST_LIMIT = 100;
/** The states the owner list shows. */
export const OPEN_QUEUE_STATES: readonly QueueState[] = ['open', 'auto-hidden'];

export interface QueueItemLike {
  messageId: string;
  room: string;
  kind: QueueKind;
  state: QueueState;
  reporters: number;
  firstAt: number;
  lastAt: number;
}

/** What the queue reads of the item's message (absent message = erased). */
export interface QueueMessageLike {
  text: string | null;
  nick: string | null;
  flagCode: string | null;
  moderation: QueueModeration;
  deletedAt: number | null;
  heldAt?: number | null;
  publishedAt: number | null;
}

/** The owner's view of one item (AC-31). */
export interface OwnerQueueItem {
  messageId: string;
  room: string;
  text: string | null;
  nick: string | null;
  flagCode: string | null;
  kind: QueueKind;
  reporters: number;
  firstAt: number;
  lastAt: number;
  state: QueueState;
}

export const isOpenState = (state: QueueState): boolean => state !== 'closed';

/** Reporters desc, `lastAt` desc, id asc. Returns a new array. */
export function orderQueue<T extends Pick<QueueItemLike, 'messageId' | 'reporters' | 'lastAt'>>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => b.reporters - a.reporters || b.lastAt - a.lastAt || (a.messageId < b.messageId ? -1 : a.messageId > b.messageId ? 1 : 0));
}

/** A held `review` item entered the queue at `firstAt`; due once `reviewHoldMinutes` of server time passed. */
export function reviewDue(firstAt: number, now: number, reviewHoldMinutes: number): boolean {
  return now >= firstAt && now - firstAt >= reviewHoldMinutes * 60_000;
}

/** The newest `first_at` a held item may have to be due at `now`. */
export const reviewDueBefore = (now: number, reviewHoldMinutes: number): number => now - reviewHoldMinutes * 60_000;

/**
 * A message that was held and never published (released rows are published, so `publishedAt` is set): its restore is
 * a release (AC-7: new `createdAt`), not a re-publication with the original one.
 */
export const neverShown = (m: Pick<QueueMessageLike, 'heldAt' | 'publishedAt'>): boolean => m.heldAt !== null && m.heldAt !== undefined && m.publishedAt === null;

export type QueueStep =
  /** Closed item: nothing changes (a repeated action answers ok). */
  | { kind: 'noop' }
  /** Close the item; the message stays as it is (dismiss, or the message already is in the asked state / deleted). */
  | { kind: 'close' }
  /**
   * [А19] Dismiss of a REPORT item on a shown message (the owner judged it fine): close, message unchanged, and set
   * `restored_at`, so earlier reports no longer count toward the night auto-hide (EC-7 count base).
   */
  | { kind: 'dismiss-shown' }
  /** Held → ok through the hold gate (AC-7), item closed and `restored_at` set. */
  | { kind: 'release-held' }
  /** Hidden and never shown (auto-hidden review) → ok with a new `createdAt`, item closed and `restored_at` set. */
  | { kind: 'release-hidden' }
  /** Hidden after it was shown → ok, `messages` with its original `createdAt`, item closed and `restored_at` set. */
  | { kind: 'restore-shown' }
  /** Shown → hidden, room `update {moderation:'hidden'}` (AC-19), item closed. */
  | { kind: 'hide-shown' }
  /** Held → hidden through the hold gate, no room publication, item closed. */
  | { kind: 'hide-held' };

/** The effect of `action` on an item of `kind` in `state` whose message is `message` (null = erased). */
export function queueStep(
  state: QueueState,
  action: ChatQueueAction,
  message: Pick<QueueMessageLike, 'moderation' | 'deletedAt' | 'heldAt' | 'publishedAt'> | null,
  kind?: QueueKind,
): QueueStep {
  if (state === 'closed') return { kind: 'noop' };
  if (action === 'dismiss' && kind === 'report' && message !== null && message.deletedAt === null && message.moderation === 'ok') return { kind: 'dismiss-shown' };
  if (action === 'dismiss' || message === null || message.deletedAt !== null) return { kind: 'close' };
  if (action === 'restore') {
    if (message.moderation === 'held') return { kind: 'release-held' };
    if (message.moderation === 'hidden') return neverShown(message) ? { kind: 'release-hidden' } : { kind: 'restore-shown' };
    return { kind: 'close' };
  }
  if (message.moderation === 'ok') return { kind: 'hide-shown' };
  if (message.moderation === 'held') return { kind: 'hide-held' };
  return { kind: 'close' };
}

/** The owner's view: text, nick and flag of the message (null when erased or deleted), no subject or reporter ids. */
export function projectItem(item: QueueItemLike, message: Pick<QueueMessageLike, 'text' | 'nick' | 'flagCode' | 'deletedAt'> | null): OwnerQueueItem {
  const gone = message === null || message.deletedAt !== null;
  return {
    messageId: item.messageId,
    room: item.room,
    text: gone ? null : message.text,
    nick: gone ? null : message.nick,
    flagCode: gone ? null : message.flagCode,
    kind: item.kind,
    reporters: item.reporters,
    firstAt: item.firstAt,
    lastAt: item.lastAt,
    state: item.state,
  };
}

/**
 * The owner moderation queue of the chat (SPEC-16 [П-7]; AC-11, AC-19, AC-31, AC-32), application ring.
 * - `list()`: open items (`open` and `auto-hidden`) with the message's text, nick and flag; no reporter or author ids.
 * - `inspect(id)` + `act(id, action)`: the owner endpoint reads the item first (its journal row is written before the
 *   change, S15-07), then applies the action by `queueStep`. Held rows go through the hold gate (`chat/hold.ts`), so
 *   the owner, the review timeout and the author never decide one message twice; shown rows change by one
 *   conditional UPDATE. A hide of a shown message publishes the room `update {moderation:'hidden'}` (AC-19); a restore
 *   of a message hidden after it was shown publishes `messages` with its original `createdAt`.
 * - `hideShown(id, now, state)`: the same hide for the night report rule (P7, system actor).
 * Log lines carry event names only (NFR-6).
 */
import type { ChatQueueAction } from '@time2fest/contracts';
import { OPEN_QUEUE_STATES, orderQueue, projectItem, QUEUE_LIST_LIMIT, queueStep, type OwnerQueueItem, type QueueStep } from '../domain/chat/queue';
import type { RightsDb } from '../rights/ports';
import type { ChatHold } from './hold';
import type { ChatMessageRow, ChatQueueRow, ChatQueueState, MessageStore, QueueStore } from './ports';
import type { ChatPublisher } from './publisher';
import type { HoldStore as ChatHoldStore } from './ports';

export interface ChatQueueDeps {
  db(): Promise<RightsDb>;
  queue: QueueStore;
  messages: Pick<MessageStore, 'get'>;
  holds: Pick<ChatHoldStore, 'setShownModeration'>;
  hold: Pick<ChatHold, 'decide' | 'releaseHidden'>;
  publisher: Pick<ChatPublisher, 'publishHidden' | 'publishRestored'>;
  clock: { now(): number };
  log: { warn(fields: Record<string, unknown>): void };
}

export interface QueueInspection {
  item: ChatQueueRow;
  message: ChatMessageRow | null;
  step: QueueStep;
}

export type QueueActResult = { ok: true; changed: boolean; state: ChatQueueState; moderation: ChatMessageRow['moderation'] | null } | { ok: false; code: 'not-found' };

export interface ChatQueue {
  list(limit?: number): Promise<OwnerQueueItem[]>;
  /** The item, its message and what `action` would do; null = no such item. */
  inspect(messageId: string, action: ChatQueueAction): Promise<QueueInspection | null>;
  /**
   * Applies `action` (a closed item → `changed: false`). `expected` = the step the caller journalled after `inspect`:
   * when the state moved in between and the step differs, nothing changes (`changed: false`), so no change ever goes
   * without its journal row (S16-08).
   */
  act(messageId: string, action: ChatQueueAction, expected?: QueueStep['kind']): Promise<QueueActResult>;
  /** Hides a shown message (AC-19) and sets its item's state; false when it was not shown (P7 night rule). */
  hideShown(messageId: string, itemState: ChatQueueState): Promise<boolean>;
}

export function createChatQueue(deps: ChatQueueDeps): ChatQueue {
  async function hideShownRow(db: RightsDb, id: string): Promise<ChatMessageRow | null> {
    const row = await deps.holds.setShownModeration(db, id, 'ok', 'hidden');
    if (row === null) return null;
    const status = await deps.publisher.publishHidden(row.room, row.id).catch(() => 'failed' as const);
    if (status === 'failed') deps.log.warn({ event: 'chat-hide-publish', result: status });
    return row;
  }

  async function inspect(messageId: string, action: ChatQueueAction): Promise<QueueInspection | null> {
    const db = await deps.db();
    const item = await deps.queue.get(db, messageId);
    if (item === null) return null;
    const message = await deps.messages.get(db, messageId);
    return { item, message, step: queueStep(item.state, action, message, item.kind) };
  }

  return {
    async list(limit = QUEUE_LIST_LIMIT) {
      const db = await deps.db();
      const items = orderQueue(await deps.queue.list(db, OPEN_QUEUE_STATES, limit));
      const out: OwnerQueueItem[] = [];
      for (const item of items) out.push(projectItem(item, await deps.messages.get(db, item.messageId)));
      return out;
    },

    inspect,

    async act(messageId, action, expected) {
      const seen = await inspect(messageId, action);
      if (seen === null) return { ok: false, code: 'not-found' };
      const { step } = seen;
      if (step.kind === 'noop' || (expected !== undefined && step.kind !== expected)) return { ok: true, changed: false, state: seen.item.state, moderation: seen.message?.moderation ?? null };
      const db = await deps.db();
      const now = deps.clock.now();
      let row: ChatMessageRow | null = null;
      let restored = false;
      switch (step.kind) {
        case 'release-held':
          row = await deps.hold.decide(messageId, 'ok');
          restored = true;
          break;
        case 'release-hidden':
          row = await deps.hold.releaseHidden(messageId);
          restored = true;
          break;
        case 'restore-shown': {
          row = await deps.holds.setShownModeration(db, messageId, 'hidden', 'ok');
          if (row !== null) {
            const status = await deps.publisher.publishRestored(row.room, row).catch(() => 'failed' as const);
            if (status === 'failed') deps.log.warn({ event: 'chat-restore-publish', result: status });
          }
          restored = true;
          break;
        }
        case 'hide-shown':
          row = await hideShownRow(db, messageId);
          break;
        case 'hide-held':
          row = await deps.hold.decide(messageId, 'hidden');
          break;
        case 'dismiss-shown':
          // [А19]: the owner judged the shown message fine; the night rule counts only reports after this instant.
          restored = true;
          break;
        case 'close':
          break;
      }
      // A lost race (the timeout, the author or another owner decided first) still closes the item.
      await deps.queue.setState(db, messageId, 'closed', restored ? now : undefined);
      const message = row ?? (await deps.messages.get(db, messageId));
      return { ok: true, changed: true, state: 'closed', moderation: message?.moderation ?? null };
    },

    async hideShown(messageId, itemState) {
      const db = await deps.db();
      const row = await hideShownRow(db, messageId);
      if (row === null) return false;
      await deps.queue.setState(db, messageId, itemState);
      return true;
    },
  };
}

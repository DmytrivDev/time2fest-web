/**
 * Chat observers (SPEC-15 [П-12]): a generic extension point. The send service calls `onAccepted` after a regular
 * message was published, the chat ticker calls `tick`, the `chat-flush` door calls `flush`. The list is empty in
 * this phase; P16 (greetings counter) adds its single row, and nothing else registers observers. A failing
 * observer never stops the others or the caller (`runObservers`).
 */
import type { FastStore } from '../ports';
import type { ChatMessageRow } from './ports';

/** What an observer is given; later phases may add fields (additive). */
export interface ChatObserverCtx {
  now: number;
  fast: () => FastStore;
}

export interface ChatObserver {
  key: string;
  onAccepted(msg: ChatMessageRow, ctx: ChatObserverCtx): void | Promise<void>;
  tick?(now: number, ctx: ChatObserverCtx): void | Promise<void>;
  flush?(now: number, ctx: ChatObserverCtx): void | Promise<void>;
}

export const chatObservers: readonly ChatObserver[] = [];

/** Calls `fn` for each observer in order; a throw of one is swallowed and counted. Returns the failure count. */
export async function runObservers(observers: readonly ChatObserver[], fn: (o: ChatObserver) => void | Promise<void>): Promise<number> {
  let failed = 0;
  for (const o of observers) {
    try {
      await fn(o);
    } catch {
      failed++;
    }
  }
  return failed;
}

/**
 * Chat observers (SPEC-15 [П-12]): a generic extension point. The send service calls `onAccepted` after a regular
 * message was published (after the answer, never awaited by it: A15-05), the chat ticker calls `tick`, the `chat-flush`
 * door calls `flush`. The list lives in `registries/chatObservers.ts` (one row per observer: removing the row and the
 * observer's files removes it). A failing observer never stops the others or the caller (`runObservers`).
 */
import type { FastStore } from '../ports';
import type { RightsQuery } from '../rights/ports';
import type { ChatMessageRow } from './ports';
import type { ChatMessageStore } from './store';
import type { ChatSystem } from './system';

/**
 * What an observer is given: generic chat ports only (A15-01). An observer keeps its own state and configuration in
 * its own factory; nothing here knows any observer.
 */
export interface ChatObserverCtx {
  now: number;
  fast: () => FastStore;
  /** The chat database (rights pool); absent in tests that do not wire it. */
  db?: () => Promise<RightsQuery>;
  /** The system-message interface; absent in tests that do not wire it. */
  system?: () => ChatSystem;
  /** The message store; absent in tests that do not wire it. */
  messages?: ChatMessageStore;
}

export interface ChatObserver {
  key: string;
  onAccepted(msg: ChatMessageRow, ctx: ChatObserverCtx): void | Promise<void>;
  tick?(now: number, ctx: ChatObserverCtx): void | Promise<void>;
  flush?(now: number, ctx: ChatObserverCtx): void | Promise<void>;
}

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

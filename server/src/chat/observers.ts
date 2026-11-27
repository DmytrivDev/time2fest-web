/**
 * Chat observers (SPEC-15 [П-12]): a generic extension point. The send service calls `onAccepted` after a regular
 * message was published, the chat ticker calls `tick`, the `chat-flush` door calls `flush`. The list holds one
 * row, P16 (greetings counter, behind its flag); nothing else registers observers. A failing
 * observer never stops the others or the caller (`runObservers`).
 */
import type { GreetingMidnight } from '../domain/chat/greetings';
import type { GreetingsCounterConfig } from '../domain/chat/config';
import type { FastStore } from '../ports';
import type { RightsQuery } from '../rights/ports';
import { greetingsObserver, type GreetingsPending } from './greetings';
import type { ChatMessageRow } from './ports';
import type { ChatSystem } from './system';

/** What an observer is given; later phases may add fields (additive). */
export interface ChatObserverCtx {
  now: number;
  fast: () => FastStore;
  /** What the greetings counter (P16) needs; absent in tests that do not wire it (the observer then does nothing). */
  greetings?: {
    config: GreetingsCounterConfig;
    pending: GreetingsPending;
    db: () => Promise<RightsQuery>;
    system: () => ChatSystem;
    /** Midnight events of the season (country + moment), cached by the caller. */
    midnights: (now: number) => Promise<readonly GreetingMidnight[]>;
  };
}

export interface ChatObserver {
  key: string;
  onAccepted(msg: ChatMessageRow, ctx: ChatObserverCtx): void | Promise<void>;
  tick?(now: number, ctx: ChatObserverCtx): void | Promise<void>;
  flush?(now: number, ctx: ChatObserverCtx): void | Promise<void>;
}

export const chatObservers: readonly ChatObserver[] = [greetingsObserver];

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

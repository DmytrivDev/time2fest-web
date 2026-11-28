/**
 * Chat observer registry (SPEC-15 [П-12], A15-01): one row per observer, built per chat services object (`chatOf`).
 * An observer owns its state and configuration; removing its row and its files removes it (nothing else knows it).
 */
import { createGreetingsObserver } from '../chat/greetings';
import type { ChatObserver } from '../chat/observers';
import type { ChatConfig } from '../domain/chat/config';
import { presenceOf } from '../endpoints/deps';
import type { Deps } from '../endpoints/types';

export function chatObserversFor(deps: Deps, config: ChatConfig): readonly ChatObserver[] {
  return [
    // P16 greetings counter (AC-30, AC-31), behind `T2F_CHAT_CONFIG.greetingsCounter.enabled`.
    createGreetingsObserver({
      config: config.greetingsCounter,
      midnights: async (at) => [...(await presenceOf(deps).catalog(at)).catalog.events.values()],
    }),
  ];
}

/**
 * Сценарій чату імітації (`data/chat-script.json`) і моменти свята для імітатора. Генератор, що веде стрічки на такті
 * годинника, — `lib/api/sim/ChatSimRuntime` (раніше — хук `useChatSimulator` на кожній сторінці).
 * Моменти беруть ланцюжки трансляцій із шва «Ефір» (`getStreamChains`), а не з каталогу.
 */
import { englishChatScript } from '@/lib/data/demoLocale';
import { IS_DEMO_BUILD } from '@/lib/env';
import chatScript from '@/data/chat-script.json';
import { getStreamChains, withChains } from '@/lib/api/hooks/live';
import type { ChatScriptFile } from '@/lib/data/types';
import { getData } from '@/lib/data/load';
import { buildMomentContexts, type MomentContext } from './simulator';

// Демо англійською (2026-12-07): ніки й фрази сценарію — англійські (`lib/data/demoLocale`).
export const CHAT_SCRIPT = (IS_DEMO_BUILD ? englishChatScript(chatScript) : chatScript) as unknown as ChatScriptFile;

let momentsCache: MomentContext[] | null = null;
export function chatMoments(): MomentContext[] {
  if (!momentsCache) momentsCache = buildMomentContexts(withChains(getData(), getStreamChains()));
  return momentsCache;
}

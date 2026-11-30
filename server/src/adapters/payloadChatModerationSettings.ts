/**
 * Payload adapter of the global `chat-moderation-settings` (SPEC-16 AC-25), ring 4. Read-only here (edits go
 * through the owner endpoint). The value is cached for at most 10 s; a stored value out of bounds is not
 * trusted: the defaults are used for the failing fields.
 */
import type { Payload } from 'payload';
import { DEFAULT_CHAT_MODERATION, parseChatModeration, type ChatModerationSettings } from '../domain/chat/moderationSettings';
import { isDependencyFailure } from '../endpoints/pipeline';
import type { Clock } from '../ports';
import { DependencyUnavailable } from '../ports';

export const CHAT_MODERATION_SETTINGS = 'chat-moderation-settings';
export const CHAT_SETTINGS_CACHE_MS = 10_000;
const CONTEXT = { t2fTrusted: true, t2fInternal: true };

export interface ChatModerationSettingsSource {
  read(): Promise<ChatModerationSettings>;
}

/** Failing fields fall back to their defaults; the rest of the stored value is kept. */
function withoutFailing(doc: unknown, failing: readonly string[]): ChatModerationSettings {
  const rest = { ...(doc as Record<string, unknown>) };
  for (const f of failing) delete rest[f];
  const again = parseChatModeration(rest);
  return again.ok ? again.value : DEFAULT_CHAT_MODERATION;
}

export function createPayloadChatModerationSettings(opts: { payload: () => Promise<Payload>; clock: Clock }): ChatModerationSettingsSource {
  let cached: { at: number; value: ChatModerationSettings } | null = null;
  return {
    async read() {
      const now = opts.clock.now();
      if (cached && now - cached.at >= 0 && now - cached.at < CHAT_SETTINGS_CACHE_MS) return cached.value;
      try {
        const payload = await opts.payload();
        const doc = await payload.findGlobal({ slug: CHAT_MODERATION_SETTINGS as never, depth: 0, overrideAccess: true, context: CONTEXT });
        const parsed = parseChatModeration(doc);
        const value = parsed.ok ? parsed.value : withoutFailing(doc, parsed.failing);
        cached = { at: now, value };
        return value;
      } catch (err) {
        if (isDependencyFailure(err)) throw new DependencyUnavailable('postgres', { cause: err });
        throw err;
      }
    },
  };
}

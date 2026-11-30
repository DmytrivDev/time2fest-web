/**
 * `POST /api/chat/translate {messageId, to}` (SPEC-16 W34; AC-34…AC-41, NFR-5). A pass holder's translation of a visible
 * message's STORED text: `{text, from}`; `forbidden` without a pass, `not_found` for an invalid target,
 * `rate_limited`/`translate-limit` with `retryAfterMs` only while the shared AI ceiling is exhausted, `unavailable` on any
 * provider failure. The body schema strips any other key (`text`, `from`), so the client's text never reaches the
 * service. The rate rows `chat-translate` (device) and `chat-translate-ip` (client) are anti-bot guards only (no product
 * limit per pass, OQ-2).
 */
import { chatTranslateBody, type ChatTranslateBody } from '@time2fest/contracts/schemas';
import { chatThresholds } from '../chat/mode';
import { createChatTranslate, createSqlTranslationCache, type ChatTranslate } from '../chat/translate';
import { chatIpLimit } from './chatServices';
import { chatOf, moderationOf, rightsOf, type ChatServices } from './deps';
import { failure } from './pipeline';
import type { Deps, RouteRow } from './types';

// Keyed by the process-shared chat services (route-only; the service keeps no state of its own).
const translateCache = new WeakMap<ChatServices, ChatTranslate>();

/** The chat translation service of `deps` (built once per shared chat services; AI read on every call). */
export function chatTranslateOf(deps: Deps): ChatTranslate {
  const chat = chatOf(deps);
  let built = translateCache.get(chat);
  if (built === undefined) {
    built = createChatTranslate({
      db: chat.db,
      messages: chat.messages,
      cache: createSqlTranslationCache(),
      hasPass: (subject, device) => rightsOf(deps).passes.hasPass(subject, device),
      ai: {
        reached: () => moderationOf(deps).spend.reached(),
        totals: () => moderationOf(deps).spend.totals(),
        translate: (input, options) => moderationOf(deps).translate.translate(input, options),
        async verdict(text) {
          // [А11]: the output passes the same message verdict as a send (the unattended pair while that mode is on).
          const mod = moderationOf(deps);
          const thresholds = chatThresholds(chat.mode, mod.spend.settings());
          return (await mod.verdict.verdict({ kind: 'message', text, ...(thresholds ? { thresholds } : {}) })).outcome;
        },
      },
      clock: { now: () => deps.clock.now() },
      log: deps.log,
    });
    translateCache.set(chat, built);
  }
  return built;
}

export const chatTranslateRoute: RouteRow = {
  key: 'chat-translate',
  method: 'POST',
  path: '/api/chat/translate',
  needs: ['db', 'redis'],
  subject: 'required',
  body: chatTranslateBody,
  maxBodyBytes: 1_024,
  rateLimit: 'chat-translate',
  async handler(ctx) {
    if (ctx.subject === undefined) return failure('unauthorized');
    const body = ctx.body as ChatTranslateBody;
    const limited = await chatIpLimit(ctx, 'chat-translate-ip');
    if (limited) return limited;
    return chatTranslateOf(ctx.deps).translate({ subject: ctx.subject, device: ctx.device, messageId: body.messageId, to: body.to });
  },
};

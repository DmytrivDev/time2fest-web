/**
 * `POST /api/chat/react` (SPEC-15 W21; AC-10, AC-22, AC-23, AC-25, AC-40). Sets or removes the subject's reaction;
 * idempotent by content (the same state again changes nothing). The rate row `chat-react` is the outer guard; the
 * configurable `reactionsPerMin` of `T2F_CHAT_CONFIG` is applied by the service. The answer carries no counts: the
 * channel gets one aggregated `update` per message per batch.
 */
import { chatReactBody, type ChatReactBody } from '@time2fest/contracts/schemas';
import { chatActionsOf } from './chatServices';
import { failure } from './pipeline';
import type { RouteRow } from './types';

export const chatReactRoute: RouteRow = {
  key: 'chat-react',
  method: 'POST',
  path: '/api/chat/react',
  needs: ['db', 'redis'],
  subject: 'required',
  body: chatReactBody,
  maxBodyBytes: 4_096,
  rateLimit: 'chat-react',
  async handler(ctx) {
    if (ctx.subject === undefined) return failure('unauthorized');
    const body = ctx.body as ChatReactBody;
    return chatActionsOf(ctx.deps).react({ subject: ctx.subject, room: body.room, messageId: body.messageId, reaction: body.reaction, on: body.on });
  },
};

/**
 * `DELETE /api/chat/messages/:id` (SPEC-15 W22; AC-10, AC-28, AC-29, AC-40). The author deletes an own message: it is
 * marked deleted and one `deleted` event is published; a repeat is `ok` with no event. Someone else's message →
 * `forbidden`, an unknown id → `not_found`, the room's chat switched off → `unavailable`/`chat-closed`.
 */
import { chatActionsOf } from './chatServices';
import { failure } from './pipeline';
import type { RouteRow } from './types';

const ID_MAX = 64;

export const chatRemoveRoute: RouteRow = {
  key: 'chat-remove',
  method: 'DELETE',
  path: '/api/chat/messages/:id',
  needs: ['db', 'redis'],
  subject: 'required',
  maxBodyBytes: 4_096,
  rateLimit: 'chat-remove',
  async handler(ctx) {
    if (ctx.subject === undefined) return failure('unauthorized');
    const id = ctx.params?.id;
    if (id === undefined || id.length === 0 || id.length > ID_MAX) return failure('not_found');
    return chatActionsOf(ctx.deps).remove({ subject: ctx.subject, messageId: id });
  },
};

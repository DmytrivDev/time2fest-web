/**
 * `GET /api/chat/rooms/:room/history?limit=` (SPEC-15 W20; AC-17, AC-18, AC-19, AC-40, AC-56, [А4], [А5]). The newest
 * ≤200 messages of the room, oldest first, with moderation, deletion and reactions already applied, and the exact
 * channel name of the room (with the test-class prefix).
 * - Without a session (or with an absent/invalid one — `25-subject` leaves no subject): the same bytes for everybody,
 *   `Cache-Control: public, max-age=2` (row `publicWhenAnonymous`: no cookie is set on that answer).
 * - With a session: the viewer's fields (`author.isMine`, `reactions[].mine`, `viewerAuthorId`) and the viewer's own
 *   hidden messages, `Cache-Control: private, no-store`.
 * Not in `PUBLIC_ROUTES` (the edge never caches it: the answer depends on the session). No guest is created.
 * Rate rows `chat-history` (120 a minute per device) and `chat-history-ip` (600 a minute per client, S15-01), memory fallback.
 */
import { chatHistoryQuery, type ChatHistoryQuery } from '@time2fest/contracts/schemas';
import { chatActionsOf, chatIpLimit } from './chatServices';
import { failure, toResponse } from './pipeline';
import type { RouteRow } from './types';

export const CHAT_HISTORY_PUBLIC_CACHE = 'public, max-age=2';

export const chatHistoryRoute: RouteRow = {
  key: 'chat-history',
  method: 'GET',
  path: '/api/chat/rooms/:room/history',
  publicWhenAnonymous: true,
  needs: ['db'],
  query: chatHistoryQuery,
  rateLimit: 'chat-history',
  async handler(ctx) {
    const room = ctx.params?.room;
    if (room === undefined) return failure('not_found');
    const limited = await chatIpLimit(ctx, 'chat-history-ip');
    if (limited) return limited;
    const query = (ctx.query ?? {}) as ChatHistoryQuery;
    const viewer = ctx.subject !== undefined && ctx.subject !== '' ? ctx.subject : undefined;
    const outcome = await chatActionsOf(ctx.deps).history({ room, ...(query.limit !== undefined ? { limit: query.limit } : {}), ...(viewer ? { viewer } : {}) });
    if (!outcome.ok || viewer !== undefined) return outcome;
    const res = toResponse(outcome);
    const headers = new Headers(res.headers);
    headers.set('cache-control', CHAT_HISTORY_PUBLIC_CACHE);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  },
};

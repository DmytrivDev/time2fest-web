/**
 * `POST /api/chat/reports {room, messageId}` (SPEC-16 W30; AC-26…AC-30, NFR-5). A report about a visible message of
 * someone else: `ok` (also for a repeat and for an own message, which store nothing), `not_found` for an invalid
 * target, `rate_limited` with `retryAfterMs` past the configurable limit. The rate rows `chat-report` (device) and
 * `chat-report-ip` (client) are the outer guards; the configurable limit lives in the service (`chat/reports.ts`).
 */
import { chatReportBody, type ChatReportBody } from '@time2fest/contracts/schemas';
import { createSqlReportStore } from '../chat/moderationStores';
import { createChatReports, type ChatReports } from '../chat/reports';
import { chatIpLimit } from './chatServices';
import { chatOf, type ChatServices } from './deps';
import { failure } from './pipeline';
import type { Deps, RouteRow } from './types';

// Keyed by the process-shared chat services (route-only; the service keeps no state of its own).
const reportsCache = new WeakMap<ChatServices, ChatReports>();

/** The report service of `deps` (built once per shared chat services). */
export function chatReportsOf(deps: Deps): ChatReports {
  const chat = chatOf(deps);
  let built = reportsCache.get(chat);
  if (built === undefined) {
    built = createChatReports({
      db: chat.db,
      messages: chat.messages,
      queue: chat.queue,
      reports: createSqlReportStore(),
      ownerQueue: chat.ownerQueue,
      mode: chat.mode,
      settings: { read: () => chat.moderationSettings.read() },
      clock: { now: () => deps.clock.now() },
      log: deps.log,
    });
    reportsCache.set(chat, built);
  }
  return built;
}

export const chatReportRoute: RouteRow = {
  key: 'chat-report',
  method: 'POST',
  path: '/api/chat/reports',
  needs: ['db', 'redis'],
  subject: 'required',
  body: chatReportBody,
  maxBodyBytes: 1_024,
  rateLimit: 'chat-report',
  async handler(ctx) {
    if (ctx.subject === undefined) return failure('unauthorized');
    const body = ctx.body as ChatReportBody;
    const limited = await chatIpLimit(ctx, 'chat-report-ip');
    if (limited) return limited;
    return chatReportsOf(ctx.deps).report({ subject: ctx.subject, room: body.room, messageId: body.messageId });
  },
};

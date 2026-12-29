/**
 * Composition of the chat history / react / remove service (SPEC-15 W20 … W22) for the routes `chatHistory`,
 * `chatReact` and `chatRemove`. Built once per shared chat services (door deps made with `Object.create` share it),
 * like `chatSendOf`. The application ring must not import endpoints, so the wiring lives here.
 */
import { createChatLimits } from '../chat/limits';
import { channelOfRoom } from '../chat/publisher';
import { createChatActionsService, type ChatActionsService } from '../chat/service';
import { channelName } from '../domain/realtime/channels';
import { checkKeyedLimit } from '../platform/rateLimit';
import { channelClassesFor } from '../registries/channels';
import { rateLimitRegistry } from '../registries/rateLimits';
import { authorIdsOf, catalogStoreOf, chatOf, rightsOf, siteOf, type ChatServices } from './deps';
import type { ApiFailure, Ctx, Deps } from './types';

/** The per-client (`ipDay`) outer rows of the chat routes (S15-01, S15-03): keyed rows, counted by the handler. */
export type ChatIpRow = 'chat-history-ip' | 'chat-react-ip' | 'chat-report-ip' | 'chat-send-ip' | 'chat-translate-ip';

/**
 * Counts one request of the client (`ipDay`) against `rowKey`; `rate_limited` beyond it, otherwise undefined. Runs in
 * the handler, after `40-idempotency`, so an idempotent repeat is never counted. The subject/device row of the route
 * stays the tight per-person guard; this one is generous (a NAT carries many people) and only stops a client that
 * drops its cookies (a fresh device or guest per request).
 */
export async function chatIpLimit(ctx: Ctx, rowKey: ChatIpRow): Promise<ApiFailure | undefined> {
  const row = rateLimitRegistry.find((r) => r.key === rowKey);
  if (row === undefined) return { ok: false, error: { code: 'unknown' } };
  const verdict = await checkKeyedLimit(row, await ctx.client.ipDay(), { fast: ctx.deps.redis, memory: ctx.deps.memory }, ctx.clock.now());
  return verdict.ok ? undefined : { ok: false, error: verdict.error };
}

const ISOS_TTL_MS = 30_000;
const actionsCache = new WeakMap<ChatServices, ChatActionsService>();

/** The history / react / remove service of `deps` (built once per root deps). */
export function chatActionsOf(deps: Deps): ChatActionsService {
  const chat = chatOf(deps);
  let built = actionsCache.get(chat);
  if (built === undefined) {
    let isos: { at: number; set: ReadonlySet<string> } | undefined;
    const rows = channelClassesFor(deps.env.class);
    built = createChatActionsService({
      config: chat.config,
      db: chat.db,
      messages: chat.messages,
      reactions: chat.reactions,
      settings: chat.settings,
      publisher: chat.publisher,
      updates: chat.updates,
      limits: createChatLimits({ fast: () => deps.redis, memory: deps.memory, settings: chat.settings, messages: chat.messages, config: chat.config, slowMode: chat.slowMode }),
      clock: { now: () => deps.clock.now() },
      async catalogIsos() {
        const now = deps.clock.now();
        if (isos !== undefined && now >= isos.at && now - isos.at < ISOS_TTL_MS) return isos.set;
        const stored = await catalogStoreOf(deps).read();
        const set = new Set(stored.countries.flatMap((c) => (typeof c.iso === 'string' ? [c.iso.toUpperCase()] : [])));
        isos = { at: now, set };
        return set;
      },
      switches: async () => (await siteOf(deps).store.read()).switches,
      authorIdOf: (subject, now) => authorIdsOf(deps).authorIdOf(subject, now),
      isBlocked: (subject, ctx) => rightsOf(deps).bans.isBlocked(subject, ctx),
      channelOf(room) {
        const target = channelOfRoom(room);
        const row = target === null ? undefined : rows.find((r) => r.key === target.classKey);
        return row === undefined || target === null ? undefined : channelName(row, target.key, deps.realtime?.prefix ?? '');
      },
      log: deps.log,
      queue: chat.queue,
      slowMode: chat.slowMode,
      quietMark: () => chat.quietMark(),
    });
    actionsCache.set(chat, built);
  }
  return built;
}

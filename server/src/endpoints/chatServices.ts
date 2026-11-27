/**
 * Composition of the chat history / react / remove service (SPEC-15 W20 … W22) for the routes `chatHistory`,
 * `chatReact` and `chatRemove`. Built once per shared chat services (door deps made with `Object.create` share it),
 * like `chatSendOf`. The application ring must not import endpoints, so the wiring lives here.
 */
import { createChatLimits } from '../chat/limits';
import { channelOfRoom } from '../chat/publisher';
import { createChatActionsService, type ChatActionsService } from '../chat/service';
import { channelName } from '../domain/realtime/channels';
import { channelClassesFor } from '../registries/channels';
import { authorIdsOf, catalogStoreOf, chatOf, siteOf, type ChatServices } from './deps';
import type { Deps } from './types';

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
      limits: createChatLimits({ fast: () => deps.redis, memory: deps.memory, settings: chat.settings, config: chat.config }),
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
      channelOf(room) {
        const target = channelOfRoom(room);
        const row = target === null ? undefined : rows.find((r) => r.key === target.classKey);
        return row === undefined || target === null ? undefined : channelName(row, target.key, deps.realtime?.prefix ?? '');
      },
      log: deps.log,
    });
    actionsCache.set(chat, built);
  }
  return built;
}

/**
 * `POST /api/chat/send` (SPEC-15 [П-4]; AC-1 … AC-14, AC-26, AC-27, NFR-5). The subject is the session's (a guest is
 * created on the first write); the body is strict and ≤4 KB; the rate row `chat-send` is the outer guard and the
 * configurable limits of `T2F_CHAT_CONFIG` are applied by the service; a repeat of the same `clientId` returns the first
 * result (`chat-send` idempotency row, 24 h). The text, the nick and the subject id are never logged (NFR-7).
 */
import { randomInt } from 'node:crypto';
import { chatSendBody, type ChatSendBody } from '@time2fest/contracts/schemas';
import { createNewAuthorCheck } from '../chat/hold';
import { createChatLimits } from '../chat/limits';
import { chatThresholds } from '../chat/mode';
import { createChatSendService, type ChatSendService } from '../chat/service';
import { authorIdsOf, catalogStoreOf, chatOf, eventsOf, moderationOf, rightsOf, siteOf, type ChatServices } from './deps';
import { chatIpLimit } from './chatServices';
import { failure } from './pipeline';
import type { Deps, RouteRow } from './types';

const ISOS_TTL_MS = 30_000;
/** Keyed by the shared chat services, so door deps made with `Object.create` share one send service. */
const sendCache = new WeakMap<ChatServices, ChatSendService>();

/** The send service of `deps` (built once per root deps). */
export function chatSendOf(deps: Deps): ChatSendService {
  const chat = chatOf(deps);
  let built = sendCache.get(chat);
  if (built === undefined) {
    let isos: { at: number; set: ReadonlySet<string> } | undefined;
    built = createChatSendService({
      config: chat.config,
      db: chat.db,
      messages: chat.messages,
      publisher: chat.publisher,
      limits: createChatLimits({ fast: () => deps.redis, memory: deps.memory, settings: chat.settings, messages: chat.messages, config: chat.config, slowMode: chat.slowMode }),
      observers: chat.observers,
      observerCtx: chat.observerCtx,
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
      isBlocked: (subject, ctx) => rightsOf(deps).bans.isBlocked(subject, ctx),
      hasPass: (subject, device) => rightsOf(deps).passes.hasPass(subject, device),
      profile: (subject, edgeCountry) => rightsOf(deps).profiles.get(subject, edgeCountry),
      async verdict(text) {
        // [П-4], AC-43: the unattended thresholds while that mode is on; the stored day pair otherwise.
        const mod = moderationOf(deps);
        const thresholds = chatThresholds(chat.mode, mod.spend.settings());
        return (await mod.verdict.verdict({ kind: 'message', text, ...(thresholds ? { thresholds } : {}) })).outcome;
      },
      authorIdOf: (subject, now) => authorIdsOf(deps).authorIdOf(subject, now),
      events: { internal: () => (deps.events === undefined ? undefined : eventsOf(deps).publisher), log: deps.log },
      log: deps.log,
      random: () => randomInt(0, 0x1_0000_0000) / 0x1_0000_0000,
      alarm: { raise: (a) => deps.alarm.raise(a) },
      hold: {
        pipeline: chat.hold,
        isNewAuthor: createNewAuthorCheck({ db: chat.db, holds: chat.holds, fast: () => deps.redis }),
        // Read through the chat object on every send, so a test may swap the source.
        settings: () => chat.moderationSettings.read(),
        mode: chat.mode,
      },
    });
    sendCache.set(chat, built);
  }
  return built;
}

export const chatSendRoute: RouteRow = {
  key: 'chat-send',
  method: 'POST',
  path: '/api/chat/send',
  needs: ['db', 'redis'],
  subject: 'required',
  body: chatSendBody,
  maxBodyBytes: 4_096,
  rateLimit: 'chat-send',
  idempotency: 'chat-send',
  async handler(ctx) {
    if (ctx.subject === undefined) return failure('unauthorized');
    const body = ctx.body as ChatSendBody;
    const limited = await chatIpLimit(ctx, 'chat-send-ip');
    if (limited) return limited;
    return chatSendOf(ctx.deps).send({
      subject: ctx.subject,
      ...(ctx.subjectKind ? { subjectKind: ctx.subjectKind } : {}),
      device: ctx.device,
      edgeCountry: ctx.client.country,
      room: body.room,
      text: body.text,
      ...(body.replyToId !== undefined ? { replyToId: body.replyToId } : {}),
    });
  },
};

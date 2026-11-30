/**
 * The owner's chat announcement endpoints `/cms-api/chat/announcements*` (SPEC-15 W28, [П-9], [А11]; AC-35, AC-36),
 * Payload glue (ring 4): the actions are `chat/announcements.ts`. Served in every class; the slice «Чат» calls them.
 * - `GET /cms-api/chat/announcements` -> `{ ok, value: { announcements } }`: the 20 most recent, newest first.
 * - `POST /cms-api/chat/announcements` `announcementBody {text: 1..500}` (strict) -> `{ ok, value: { announcement } }`;
 *   published into World only, as plain text; a blank text -> 400 `validation`.
 * - `POST /cms-api/chat/announcements/remove {id}` -> `{ ok, value: { removed: true } }`; unknown or already removed
 *   -> 404 `not-found`.
 * All: behind the Access gate and the `owner` role, else 403 `forbidden`; POST bodies are JSON of at most 4 KB (500
 * characters may take up to 2 KB of UTF-8), else 400 `validation`. A change writes one journal row in its own
 * transaction after the chat store answered (chat tables live on the rights pool, the journal on Payload's: no single
 * transaction spans both). The announcement's journal row is written FIRST (S15-07): a failed journal publishes
 * nothing, so the owner's retry never leaves a live duplicate or an announcement without an audit row. The
 * journal keeps the announcement text (the owner's own words, not personal data of a visitor).
 *
 * SPEC-16 [П-7] (AC-24, AC-25, AC-31, AC-32), same gate, codes and `NO_STORE`:
 * - `GET /cms-api/chat/queue` -> `{ ok, value: { items } }`: open items (`open`, `auto-hidden`), reporters desc then
 *   `lastAt` desc, fields of AC-31 — never a reporter's or the author's id.
 * - `POST /cms-api/chat/queue/action` `chatQueueActionBody {messageId, action: restore|hide|dismiss}` ->
 *   `{ ok, value: { changed, state, moderation } }`; unknown item -> 404 `not-found`; a closed item -> `changed:false`,
 *   no journal row. The journal row (`chat.queue.<action>`, before = item state and message moderation) is written
 *   FIRST (S15-07): a failed journal changes nothing.
 * - `POST /cms-api/chat/slow` `chatOwnerSlowBody {room, seconds 0..300}` -> `{ ok, value: { room, seconds } }`: journal
 *   row first, then `chat_room_settings`; the slow-mode ticker publishes the new effective value (≤ 1 s).
 * - `GET|POST /cms-api/chat/settings` -> `{ ok, value: { settings, version } }`: the chat moderation settings; POST takes
 *   any bounded subset (`chatModerationSettingsBody`), writes the global and one journal row per changed key in ONE
 *   Payload transaction; out of bounds -> 400 `validation`. Services read it within 10 s (cache).
 */
import { randomUUID } from 'node:crypto';
import { announcementBody, chatModerationSettingsBody, chatOwnerSlowBody, chatQueueActionBody } from '@time2fest/contracts/schemas';
import { commitTransaction, initTransaction, killTransaction } from 'payload';
import type { Endpoint, PayloadRequest } from 'payload';
import { z } from 'zod';
import { createPayloadJournal } from '../adapters/payloadJournal';
import { resolveActor } from '../audit/journal';
import { CHAT_MODERATION_SETTINGS } from '../adapters/payloadChatModerationSettings';
import { createChatAnnouncements, type ChatAnnouncements } from '../chat/announcements';
import { channelOfRoom } from '../chat/publisher';
import { DEFAULT_CHAT_MODERATION, parseChatModeration, type ChatModerationSettings } from '../domain/chat/moderationSettings';
import { chatOf, chatSystemOf } from '../endpoints/deps';
import type { Deps } from '../endpoints/types';
import { isRevertible } from '../registries/revertHandlers';
import { fail, isOwner, jsonBodyOf, NO_STORE } from './cmsHttp';

export const ANNOUNCEMENT_PUBLISH_ACTION = 'chat.announcement.publish';
export const ANNOUNCEMENT_REMOVE_ACTION = 'chat.announcement.remove';
const CHAT_MESSAGES = 'chat_messages';
export const QUEUE_ACTION_PREFIX = 'chat.queue.';
export const SLOW_ACTION = 'chat.room.slow';
export const SETTINGS_ACTION = 'chat.moderation-settings';
const CHAT_ROOM_SETTINGS = 'chat_room_settings';
/** The settings body may carry up to 64 room ids. */
export const SETTINGS_MAX_BODY_BYTES = 8192;
const TRUSTED = { t2fTrusted: true, t2fInternal: true };
/** Body limit of these endpoints: 500 characters of any script fit with room for the JSON around them. */
export const ANNOUNCEMENT_MAX_BODY_BYTES = 4096;

const RemoveBodySchema = z.object({ id: z.string().min(1).max(64) }).strict();

const ownerActor = (req: PayloadRequest) => ({ ...resolveActor(req.user, req.context), kind: 'owner' as const });

function announcementsOf(deps: Deps): ChatAnnouncements {
  return createChatAnnouncements({ system: chatSystemOf(deps), db: chatOf(deps).db, messages: chatOf(deps).messages, now: () => deps.clock.now(), newId: randomUUID });
}

/** One journal row in its own transaction. */
async function journal(
  req: PayloadRequest,
  at: number,
  action: string,
  id: string,
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
  collection: string = CHAT_MESSAGES,
): Promise<void> {
  const started = await initTransaction(req);
  try {
    await createPayloadJournal(isRevertible).append(req, { actor: ownerActor(req), action, target: { collection, id }, at, before, after, revertOf: null });
    if (started) await commitTransaction(req);
  } catch (err) {
    if (started) await killTransaction(req);
    throw err;
  }
}

function listEndpoint(resolve: () => Promise<Deps>): Endpoint {
  return {
    path: '/chat/announcements',
    method: 'get',
    handler: async (req) => {
      if (!isOwner(req)) return fail('forbidden');
      try {
        const announcements = await announcementsOf(await resolve()).list();
        return Response.json({ ok: true, value: { announcements } }, { headers: NO_STORE });
      } catch {
        return fail('unavailable');
      }
    },
  };
}

function publishEndpoint(resolve: () => Promise<Deps>): Endpoint {
  return {
    path: '/chat/announcements',
    method: 'post',
    handler: async (req) => {
      if (!isOwner(req)) return fail('forbidden');
      const body = await jsonBodyOf(req, announcementBody, ANNOUNCEMENT_MAX_BODY_BYTES);
      if (body === null) return fail('validation');
      try {
        const deps = await resolve();
        // The journal row is written first, in its own transaction; if it fails, nothing is published (S15-07).
        const announcement = await announcementsOf(deps).publish(body.text, (a) =>
          journal(req, a.createdAt, ANNOUNCEMENT_PUBLISH_ACTION, a.id, null, { room: 'world', text: a.text }),
        );
        if (announcement === null) return fail('validation');
        return Response.json({ ok: true, value: { announcement } }, { headers: NO_STORE });
      } catch {
        return fail('unavailable');
      }
    },
  };
}

function removeEndpoint(resolve: () => Promise<Deps>): Endpoint {
  return {
    path: '/chat/announcements/remove',
    method: 'post',
    handler: async (req) => {
      if (!isOwner(req)) return fail('forbidden');
      const body = await jsonBodyOf(req, RemoveBodySchema);
      if (body === null) return fail('validation');
      try {
        const deps = await resolve();
        if (!(await announcementsOf(deps).remove(body.id))) return fail('not-found');
        await journal(req, deps.clock.now(), ANNOUNCEMENT_REMOVE_ACTION, body.id, { room: 'world' }, { deleted: true });
        return Response.json({ ok: true, value: { removed: true } }, { headers: NO_STORE });
      } catch {
        return fail('unavailable');
      }
    },
  };
}

function queueListEndpoint(resolve: () => Promise<Deps>): Endpoint {
  return {
    path: '/chat/queue',
    method: 'get',
    handler: async (req) => {
      if (!isOwner(req)) return fail('forbidden');
      try {
        const items = await chatOf(await resolve()).ownerQueue.list();
        return Response.json({ ok: true, value: { items } }, { headers: NO_STORE });
      } catch {
        return fail('unavailable');
      }
    },
  };
}

function queueActionEndpoint(resolve: () => Promise<Deps>): Endpoint {
  return {
    path: '/chat/queue/action',
    method: 'post',
    handler: async (req) => {
      if (!isOwner(req)) return fail('forbidden');
      const body = await jsonBodyOf(req, chatQueueActionBody);
      if (body === null) return fail('validation');
      try {
        const deps = await resolve();
        const queue = chatOf(deps).ownerQueue;
        const seen = await queue.inspect(body.messageId, body.action);
        if (seen === null) return fail('not-found');
        if (seen.step.kind !== 'noop') {
          // Journal first (S15-07): ids and states only — never the text or the author.
          await journal(
            req,
            deps.clock.now(),
            `${QUEUE_ACTION_PREFIX}${body.action}`,
            body.messageId,
            { kind: seen.item.kind, state: seen.item.state, moderation: seen.message?.moderation ?? null },
            { action: body.action },
          );
        }
        // S16-08: the step journalled above; a state that moved in between changes nothing.
        const res = await queue.act(body.messageId, body.action, seen.step.kind);
        if (!res.ok) return fail('not-found');
        return Response.json({ ok: true, value: { changed: res.changed, state: res.state, moderation: res.moderation } }, { headers: NO_STORE });
      } catch {
        return fail('unavailable');
      }
    },
  };
}

function slowEndpoint(resolve: () => Promise<Deps>): Endpoint {
  return {
    path: '/chat/slow',
    method: 'post',
    handler: async (req) => {
      if (!isOwner(req)) return fail('forbidden');
      const body = await jsonBodyOf(req, chatOwnerSlowBody);
      if (body === null || channelOfRoom(body.room) === null) return fail('validation');
      try {
        const deps = await resolve();
        const chat = chatOf(deps);
        const db = await chat.db();
        const before = await chat.settings.get(db, body.room);
        const now = deps.clock.now();
        await journal(req, now, SLOW_ACTION, body.room, { slowSeconds: before?.slowSeconds ?? null }, { slowSeconds: body.seconds }, CHAT_ROOM_SETTINGS);
        await chat.settings.setSlow(db, body.room, body.seconds, now);
        // The 1 s slow-mode ticker publishes the new effective value; follow the room even if nobody sent there yet.
        chat.slowMode.watch(body.room);
        return Response.json({ ok: true, value: { room: body.room, seconds: body.seconds } }, { headers: NO_STORE });
      } catch {
        return fail('unavailable');
      }
    },
  };
}

/** The stored settings; a stored field out of bounds reads as its default (as the services' adapter does). */
async function readSettings(req: PayloadRequest): Promise<{ value: ChatModerationSettings; version: number }> {
  const doc = (await req.payload.findGlobal({ slug: CHAT_MODERATION_SETTINGS as never, req, depth: 0, overrideAccess: true })) as unknown as Record<string, unknown>;
  const parsed = parseChatModeration(doc);
  let value = DEFAULT_CHAT_MODERATION;
  if (parsed.ok) value = parsed.value;
  else {
    const rest = { ...doc };
    for (const f of parsed.failing) delete rest[f];
    const again = parseChatModeration(rest);
    if (again.ok) value = again.value;
  }
  const version = typeof doc.version === 'number' ? doc.version : 0;
  return { value, version };
}

const trusted = (req: PayloadRequest): PayloadRequest => ({ ...req, context: { ...req.context, ...TRUSTED } }) as PayloadRequest;

function settingsGetEndpoint(): Endpoint {
  return {
    path: '/chat/settings',
    method: 'get',
    handler: async (req) => {
      if (!isOwner(req)) return fail('forbidden');
      try {
        const { value, version } = await readSettings(trusted(req));
        return Response.json({ ok: true, value: { settings: value, version } }, { headers: NO_STORE });
      } catch {
        return fail('unavailable');
      }
    },
  };
}

function settingsPostEndpoint(resolve: () => Promise<Deps>): Endpoint {
  return {
    path: '/chat/settings',
    method: 'post',
    handler: async (req) => {
      if (!isOwner(req)) return fail('forbidden');
      const body = await jsonBodyOf(req, chatModerationSettingsBody, SETTINGS_MAX_BODY_BYTES);
      if (body === null) return fail('validation');
      if (body.holdNewAuthorsRooms?.some((r) => channelOfRoom(r) === null)) return fail('validation');
      try {
        const deps = await resolve();
        const started = await initTransaction(req);
        const own = trusted(req);
        try {
          const before = await readSettings(own);
          const next: ChatModerationSettings = { ...before.value, ...body };
          const changed = (Object.keys(body) as (keyof ChatModerationSettings)[]).filter((k) => JSON.stringify(before.value[k]) !== JSON.stringify(next[k]));
          const version = changed.length > 0 ? before.version + 1 : before.version;
          if (changed.length > 0) {
            const at = deps.clock.now();
            const journalOf = createPayloadJournal(isRevertible);
            // One journal row per changed key, in the same transaction as the write.
            for (const key of changed) {
              await journalOf.append(own, {
                actor: ownerActor(req),
                action: SETTINGS_ACTION,
                target: { collection: CHAT_MODERATION_SETTINGS, id: key },
                at,
                before: { [key]: before.value[key] },
                after: { [key]: next[key] },
                revertOf: null,
              });
            }
            const data: Record<string, unknown> = { version };
            for (const key of changed) data[key] = next[key];
            await own.payload.updateGlobal({ slug: CHAT_MODERATION_SETTINGS as never, data: data as never, req: own, depth: 0, overrideAccess: true });
          }
          if (started) await commitTransaction(req);
          return Response.json({ ok: true, value: { settings: next, version } }, { headers: NO_STORE });
        } catch (err) {
          if (started) await killTransaction(req);
          throw err;
        }
      } catch {
        return fail('unavailable');
      }
    },
  };
}

/** The announcement and chat moderation endpoints, in every class. `resolve` gives the process deps (tests may pass their own). */
export function chatEndpoints(resolve: () => Promise<Deps>): Endpoint[] {
  return [
    listEndpoint(resolve),
    publishEndpoint(resolve),
    removeEndpoint(resolve),
    queueListEndpoint(resolve),
    queueActionEndpoint(resolve),
    slowEndpoint(resolve),
    settingsGetEndpoint(),
    settingsPostEndpoint(resolve),
  ];
}

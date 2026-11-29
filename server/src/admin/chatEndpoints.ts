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
 */
import { randomUUID } from 'node:crypto';
import { announcementBody } from '@time2fest/contracts/schemas';
import { commitTransaction, initTransaction, killTransaction } from 'payload';
import type { Endpoint, PayloadRequest } from 'payload';
import { z } from 'zod';
import { createPayloadJournal } from '../adapters/payloadJournal';
import { resolveActor } from '../audit/journal';
import { createChatAnnouncements, type ChatAnnouncements } from '../chat/announcements';
import { chatOf, chatSystemOf } from '../endpoints/deps';
import type { Deps } from '../endpoints/types';
import { isRevertible } from '../registries/revertHandlers';
import { fail, isOwner, jsonBodyOf, NO_STORE } from './cmsHttp';

export const ANNOUNCEMENT_PUBLISH_ACTION = 'chat.announcement.publish';
export const ANNOUNCEMENT_REMOVE_ACTION = 'chat.announcement.remove';
const CHAT_MESSAGES = 'chat_messages';
/** Body limit of these endpoints: 500 characters of any script fit with room for the JSON around them. */
export const ANNOUNCEMENT_MAX_BODY_BYTES = 4096;

const RemoveBodySchema = z.object({ id: z.string().min(1).max(64) }).strict();

const ownerActor = (req: PayloadRequest) => ({ ...resolveActor(req.user, req.context), kind: 'owner' as const });

function announcementsOf(deps: Deps): ChatAnnouncements {
  return createChatAnnouncements({ system: chatSystemOf(deps), db: chatOf(deps).db, messages: chatOf(deps).messages, now: () => deps.clock.now(), newId: randomUUID });
}

/** One journal row in its own transaction. */
async function journal(req: PayloadRequest, at: number, action: string, id: string, before: Record<string, unknown> | null, after: Record<string, unknown> | null): Promise<void> {
  const started = await initTransaction(req);
  try {
    await createPayloadJournal(isRevertible).append(req, { actor: ownerActor(req), action, target: { collection: CHAT_MESSAGES, id }, at, before, after, revertOf: null });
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

/** The announcement endpoints, in every class. `resolve` gives the process deps (tests may pass their own). */
export function chatEndpoints(resolve: () => Promise<Deps>): Endpoint[] {
  return [listEndpoint(resolve), publishEndpoint(resolve), removeEndpoint(resolve)];
}

/**
 * Chat test doors (SPEC-15 W36, AC-52, [А21]). Part of the doors module: loaded only through the dynamic doors
 * `import()`, so they exist only in the `test` class with `T2F_TEST_DOORS=1`. Every door works on the chat services of
 * the process (`chatOf`: one publisher, one update marker set), never on a second copy.
 *
 * - `POST /api/_test/chat/seed {room, messages[]}` — inserts and publishes messages at a given time (`createdAt`,
 *   default the server clock). A regular element is `{text, nick, flagCode, createdAt?, badges?, lang?}` (no subject; the
 *   author id is derived from the nick); a system element is `{system, createdAt?, id?}` and goes through the system
 *   interface (allowed kinds only). Answers the ids in input order. Board extras of a regular element (P14b, so a seed
 *   can repeat a sim dump row for row): `replyTo` — the index of an earlier regular element of the same call, or a
 *   stored quote `{id, nick, excerpt}` (a target outside the seed); `reactions` — counts per reaction id (distinct
 *   synthetic subjects `seed:<message id>:<reaction>:<n>`); `deleted` — the row is stored as removed by its author.
 * - `POST /api/_test/chat/slow {room, seconds}` — the room's slow-mode row (`chat_room_settings`) and a `slow-mode`
 *   event on the room channel.
 * - `POST /api/_test/chat/flush {}` — closes the open batches and the counter minute now: waits out the realtime batch
 *   window, one update tick, the observers' `flush`, then waits again (the update ticker does not run in `test`).
 * - `POST /api/_test/chat/traffic {room, messages?, reactions?, messageId?, reaction?, durationMs?}` — scripted
 *   traffic for the load run and AC-24: `messages` regular messages of synthetic authors, `reactions` reactions of
 *   distinct synthetic subjects on `messageId` (default: the last message this call wrote, else the room's newest),
 *   spread over `durationMs` of real time in ten steps (default all at once). The reacted message is marked dirty, so
 *   the next flush publishes one `update`.
 *
 * `reset` calls `clearChatTables`: the three chat tables, the update markers, the fault switch and the `chat:*` keys of
 * the node memory store (the Redis `chat:*` keys go with the worktree prefix wipe).
 */
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { CHAT_REACTION_IDS, type ChatReactionId } from '@time2fest/contracts';
import { chatFlushDoor, chatSeedDoor, chatSlowDoor, chatSystemSchema, chatTrafficDoor } from '@time2fest/contracts/schemas';
import { z } from 'zod';
import { rightsDbOf } from '../auth/pool';
import { chatFaults } from '../chat/faults';
import { channelOfRoom } from '../chat/publisher';
import type { ChatMessageRow, NewChatMessage } from '../chat/ports';
import { BATCH_MIN_GAP_MS, BATCH_WINDOW_MS } from '../realtime/batcher';
import { detectLang } from '../domain/chat/lang';
import { newMessageId } from '../domain/chat/ids';
import { excerptOf } from '../domain/chat/text';
import { chatOf, chatSystemOf } from '../endpoints/deps';
import { failure } from '../endpoints/pipeline';
import type { Deps, Outcome } from '../endpoints/types';
import type { DoorRow } from './registry';

/** Every table of the SPEC-15 migration (`20261127_135900_spec15_chat`). */
export const CHAT_TABLES = ['chat_reactions', 'chat_messages', 'chat_room_settings'] as const;

/** Empties the chat tables, the update markers, the fault switch and the memory-store `chat:*` keys (reset door). */
export async function clearChatTables(deps: Deps): Promise<void> {
  chatFaults.reset();
  await deps.memory.deleteByPrefix('chat:');
  if (!deps.auth) return;
  const db = await rightsDbOf(deps);
  await db.query(CHAT_TABLES.map((t) => `DELETE FROM ${t};`).join(' '));
  const chat = chatOf(deps);
  await chat.publisher.settled();
  chat.updates.clear();
}

const random = (): number => randomInt(0, 0x1_0000_0000) / 0x1_0000_0000;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const authorIdOf = (nick: string): string => `seed-${createHash('sha256').update(nick).digest('hex').slice(0, 16)}`;

/** A system element of the seed body (the regular element is the contract's). */
const seedSystemElement = z
  .object({ system: chatSystemSchema, createdAt: z.number().int().nonnegative().optional(), id: z.string().min(1).max(64).optional() })
  .strict();
/** A regular element: the contract's, plus the board extras (reply, reaction counts, deleted). */
const seedRegularElement = chatSeedDoor.shape.messages.element.extend({
  replyTo: z
    .union([
      z.number().int().nonnegative(),
      z.object({ id: z.string().min(1).max(64), nick: z.string().max(64), excerpt: z.string().max(200) }).strict(),
    ])
    .optional(),
  reactions: z.partialRecord(z.enum(CHAT_REACTION_IDS), z.number().int().min(1).max(5000)).optional(),
  deleted: z.boolean().optional(),
});
export const ChatSeedDoorBody = chatSeedDoor.extend({ messages: z.array(z.union([seedRegularElement, seedSystemElement])).min(1).max(500) });
export const ChatTrafficDoorBody = chatTrafficDoor.extend({
  reaction: z.enum(CHAT_REACTION_IDS).optional(),
  durationMs: z.number().int().min(0).max(60_000).optional(),
});

type SeedBody = z.infer<typeof ChatSeedDoorBody>;
type TrafficBody = z.infer<typeof ChatTrafficDoorBody>;

const invalidRoom = (): Outcome => failure('validation', { reason: 'room' });

function regularRow(room: string, at: number, m: { text: string; nick: string; flagCode: string; badges?: string[]; lang?: string }, authorId = authorIdOf(m.nick)): NewChatMessage {
  return {
    id: newMessageId(at, random),
    room,
    kind: 'regular',
    createdAt: at,
    subjectId: null,
    authorId,
    nick: m.nick,
    flagCode: m.flagCode,
    badges: m.badges ?? [],
    lang: m.lang ?? detectLang(m.text),
    text: m.text,
    replyTo: null,
    replyToSubject: null,
    system: null,
    moderation: 'ok',
  };
}

/** Waits until the batching publisher has flushed everything queued so far (no-op for a publisher without batches). */
async function drainBatches(deps: Deps): Promise<void> {
  const channel = deps.realtime?.publisher as { idle?: () => Promise<void> } | undefined;
  if (typeof channel?.idle !== 'function') return;
  await sleep(BATCH_WINDOW_MS + BATCH_MIN_GAP_MS + 50);
  await channel.idle();
}

export const chatSeedDoorRow: DoorRow = {
  key: 'chat-seed',
  method: 'POST',
  path: '/api/_test/chat/seed',
  body: ChatSeedDoorBody,
  async handler(ctx) {
    const { room, messages } = ctx.body as SeedBody;
    if (channelOfRoom(room) === null) return invalidRoom();
    const chat = chatOf(ctx.deps);
    const now = ctx.deps.clock.now();
    const db = await chat.db();
    const ids: string[] = [];
    const regular: ChatMessageRow[] = [];
    /** Rows of this call by input index (regular only), for `replyTo: <index>`. */
    const byIndex = new Map<number, ChatMessageRow>();
    for (const [index, m] of messages.entries()) {
      const at = m.createdAt ?? now;
      if ('system' in m) {
        const { kind, ...payload } = m.system;
        const id = m.id ?? `seed:${randomUUID()}`;
        await chatSystemOf(ctx.deps).publishSystem({ room, kind, payload, id, createdAt: at });
        ids.push(id);
        continue;
      }
      let replyTo: NewChatMessage['replyTo'] = null;
      if (typeof m.replyTo === 'number') {
        const target = index > m.replyTo ? byIndex.get(m.replyTo) : undefined;
        if (target === undefined) return failure('validation', { reason: 'reply-index' });
        replyTo = { id: target.id, nick: target.nick ?? '', excerpt: excerptOf(target.text ?? '') };
      } else if (m.replyTo !== undefined) replyTo = m.replyTo;
      let { row } = await chat.messages.insert(db, { ...regularRow(room, at, m), replyTo });
      byIndex.set(index, row);
      const counts = Object.entries(m.reactions ?? {}) as [ChatReactionId, number][];
      for (const [reaction, count] of counts) {
        await db.query(
          `INSERT INTO chat_reactions (message_id, subject_id, reaction, created_at)
           SELECT $1, 'seed:' || $1 || ':' || $2 || ':' || g, $2, $3 FROM generate_series(1, $4::int) AS g
           ON CONFLICT DO NOTHING`,
          [row.id, reaction, at, count],
        );
      }
      if (m.deleted === true) {
        await db.query('UPDATE chat_messages SET deleted_at = $2 WHERE id = $1', [row.id, at]);
        row = { ...row, deletedAt: at };
      }
      regular.push(row);
      ids.push(row.id);
    }
    if (regular.length > 0) await chat.publisher.publishMessages(room, regular);
    await chat.publisher.settled();
    return { ok: true, value: { room, ids } };
  },
};

export const chatSlowDoorRow: DoorRow = {
  key: 'chat-slow',
  method: 'POST',
  path: '/api/_test/chat/slow',
  body: chatSlowDoor,
  async handler(ctx) {
    const { room, seconds } = ctx.body as z.infer<typeof chatSlowDoor>;
    if (channelOfRoom(room) === null) return invalidRoom();
    const chat = chatOf(ctx.deps);
    const row = await chat.settings.setSlow(await chat.db(), room, seconds, ctx.deps.clock.now());
    const status = await chat.publisher.publishSlowMode(room, seconds);
    return { ok: true, value: { room: row.room, seconds: row.slowSeconds, published: status } };
  },
};

export const chatFlushDoorRow: DoorRow = {
  key: 'chat-flush',
  method: 'POST',
  path: '/api/_test/chat/flush',
  body: chatFlushDoor,
  async handler(ctx) {
    const chat = chatOf(ctx.deps);
    // Messages still in an open batch have no `published_at`, and the update gate skips them: flush those first.
    await drainBatches(ctx.deps);
    await chat.publisher.settled();
    await chat.flushNow();
    await drainBatches(ctx.deps);
    await chat.publisher.settled();
    return { ok: true, value: { now: ctx.deps.clock.now() } };
  },
};

export const chatTrafficDoorRow: DoorRow = {
  key: 'chat-traffic',
  method: 'POST',
  path: '/api/_test/chat/traffic',
  body: ChatTrafficDoorBody,
  async handler(ctx) {
    const body = ctx.body as TrafficBody;
    const { room } = body;
    if (channelOfRoom(room) === null) return invalidRoom();
    const chat = chatOf(ctx.deps);
    const db = await chat.db();
    const total = body.messages ?? 0;
    const reactions = body.reactions ?? 0;
    const reaction: ChatReactionId = body.reaction ?? 'fireworks';
    const steps = (body.durationMs ?? 0) > 0 ? 10 : 1;
    const stepMs = (body.durationMs ?? 0) / steps;
    const run = randomUUID().slice(0, 8);
    const flag = room.startsWith('country:') ? room.slice('country:'.length) : 'UA';

    let target = body.messageId;
    if (target !== undefined) {
      const row = await chat.messages.get(db, target);
      if (row === null || row.room !== room) return failure('not_found', { reason: 'message' });
    }

    const written: string[] = [];
    let sentMessages = 0;
    let sentReactions = 0;
    for (let step = 0; step < steps; step++) {
      const msgUpTo = Math.round((total * (step + 1)) / steps);
      const rows: ChatMessageRow[] = [];
      for (; sentMessages < msgUpTo; sentMessages++) {
        const nick = `Traffic${sentMessages + 1}`;
        const at = ctx.deps.clock.now();
        const { row } = await chat.messages.insert(db, regularRow(room, at, { text: `traffic ${run} ${sentMessages + 1}`, nick, flagCode: flag }, `traffic-${run}-${sentMessages + 1}`));
        rows.push(row);
        written.push(row.id);
      }
      if (rows.length > 0) await chat.publisher.publishMessages(room, rows);

      const reactUpTo = Math.round((reactions * (step + 1)) / steps);
      if (reactUpTo > sentReactions) {
        if (target === undefined) target = written[written.length - 1] ?? (await chat.messages.history(db, room, 1))[0]?.id;
        if (target === undefined) return failure('not_found', { reason: 'message' });
        const at = ctx.deps.clock.now();
        await db.query(
          `INSERT INTO chat_reactions (message_id, subject_id, reaction, created_at)
           SELECT $1, 'traffic:' || $2 || ':' || g, $3, $4 FROM generate_series($5::int, $6::int) AS g
           ON CONFLICT DO NOTHING`,
          [target, run, reaction, at, sentReactions + 1, reactUpTo],
        );
        sentReactions = reactUpTo;
        chat.updates.markDirty(room, target, at);
      }
      if (step < steps - 1) await sleep(stepMs);
    }
    await chat.publisher.settled();
    return { ok: true, value: { room, messageIds: written, ...(target === undefined ? {} : { messageId: target }), reactions: sentReactions } };
  },
};

export const chatDoors: readonly DoorRow[] = [chatFlushDoorRow, chatSeedDoorRow, chatSlowDoorRow, chatTrafficDoorRow];

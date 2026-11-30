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
 * SPEC-16 (W41, [А14], AC-55):
 * - `POST /api/_test/chat/ai {target?, mode?, ms?, verdict?, next?, ceiling?, decide?}` — the controllable AI of this
 *   process (`moderation/testAi.ts`, wired by `createModeration` in this class only). `mode` `ok|down|slow` (+ `ms` for
 *   `slow`) for `target` `moderation|translation|both` (default both); after a mode change the provider layer is
 *   re-judged at once (reset, ceiling kept, three failed calls per task that is `down`), so `down` means the task is in
 *   `fallback` when the door answers. `verdict` `allow|review|block` (+ `next` = only the next N moderation answers):
 *   the score the AI gives (`review` = the middle of the chat thresholds in force). `ceiling` `exhausted|lifted`: the
 *   night bucket at the night ceiling / both buckets at 0 (translation → `translate-limit`). `decide {messageId,
 *   action}`: the owner queue action on that item (release / hide a held message, dismiss). Answers the AI state, both
 *   task states and whether the ceiling is reached.
 * - `POST /api/_test/chat/spike {room, perMinute, authors, seconds}` — a burst through the real send service:
 *   `perMinute × seconds / 60` sends spread over `seconds` of real time, one synthetic subject per send (a profile
 *   row; `trusted` subjects get enough earlier ok messages, stored removed, to pass the new-author rule). Ends with one
 *   slow-mode ticker pass. Answers the counts by moderation and refusal reason and the room's effective slow seconds.
 *
 * `reset` calls `clearChatTables`: the chat tables (SPEC-16: reports, queue, translations, held rows with the
 * messages), the update markers, the fault switch, the `chat:*` keys of the node memory store (the Redis `chat:*` keys
 * go with the worktree prefix wipe) and the controllable AI back to `ok` (layer re-judged).
 */
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { CHAT_QUEUE_ACTIONS, CHAT_REACTION_IDS, type AiTask, type ChatReactionId } from '@time2fest/contracts';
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
import { monotonicClock } from '../clock';
import { chatThresholds } from '../chat/mode';
import { FAIL_STREAK } from '../domain/moderation/health';
import { nickKey } from '../domain/rights/nick';
import { chatOf, chatSystemOf, moderationOf } from '../endpoints/deps';
import { chatSendOf } from '../endpoints/chatSend';
import { failure } from '../endpoints/pipeline';
import type { Deps, ModerationDeps, Outcome } from '../endpoints/types';
import { testAiOf, type TestAiControl, type TestAiTask } from '../moderation/testAi';
import type { DoorRow } from './registry';

/**
 * Every table of the SPEC-15 migration (`20261127_135900_spec15_chat`) and of SPEC-16 (`20261129_225623`): reports,
 * queue items and translations first (they name messages); held rows go with `chat_messages`.
 */
export const CHAT_TABLES = ['chat_reports', 'chat_queue', 'chat_translations', 'chat_reactions', 'chat_messages', 'chat_room_settings'] as const;

/**
 * Empties the chat tables, the update markers, the fault switch and the memory-store `chat:*` keys; the controllable AI
 * back to `ok` (reset door).
 */
export async function clearChatTables(deps: Deps): Promise<void> {
  chatFaults.reset();
  await deps.memory.deleteByPrefix('chat:');
  const m = deps.moderation;
  const ai = m === undefined ? undefined : testAiOf(m.layer);
  if (m !== undefined && ai !== undefined) {
    ai.reset();
    await settleLayer(m, ai);
  }
  if (!deps.auth) return;
  const chat = chatOf(deps);
  // A verdict still in flight would otherwise land after the wipe (its UPDATE finds no row: harmless, but late).
  await chat.hold.settled();
  const db = await rightsDbOf(deps);
  await db.query(CHAT_TABLES.map((t) => `DELETE FROM ${t};`).join(' '));
  await chat.publisher.settled();
  chat.updates.clear();
}

const AI_TASKS: readonly TestAiTask[] = ['moderation', 'translation'];

/**
 * Re-judges the provider layer after a knob change: windows emptied and every provider available (`layer.reset`), the
 * spend ceiling put back when it is reached, then `FAIL_STREAK` failed calls per task whose AI is `down`, so the door
 * answers with the state the next user call meets.
 */
async function settleLayer(m: ModerationDeps, ai: TestAiControl): Promise<void> {
  m.layer.reset();
  if (m.spend.reached()) m.layer.setCeiling(true);
  const state = ai.state();
  for (const task of AI_TASKS) {
    if (state[task].mode !== 'down') continue;
    for (let i = 0; i < FAIL_STREAK; i++) {
      const signal = AbortSignal.timeout(1_000);
      if (task === 'moderation') await m.layer.call(task as AiTask, ai.provider, () => ai.provider.moderate('ping', undefined, signal));
      else await m.layer.call(task as AiTask, ai.provider, () => ai.provider.translate({ text: 'ping', to: 'en' }, signal));
    }
  }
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
    const db = await chat.db();
    const row = await chat.settings.setSlow(db, room, seconds, ctx.deps.clock.now());
    // SPEC-16 P5: published by one slow-mode ticker pass (the effective value; `chat:slow:last` kept), so a running
    // ticker never sends the same value again.
    chat.slowMode.watch(room);
    const published = (await chat.slowMode.tick(ctx.deps.clock.now())).includes(room);
    await chat.publisher.settled();
    return { ok: true, value: { room: row.room, seconds: row.slowSeconds, effective: await chat.slowMode.effective(db, room), published } };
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

export const ChatAiDoorBody = z
  .object({
    target: z.enum(['moderation', 'translation', 'both']).optional(),
    mode: z.enum(['ok', 'down', 'slow']).optional(),
    ms: z.number().int().min(1).max(30_000).optional(),
    verdict: z.enum(['allow', 'review', 'block']).optional(),
    next: z.number().int().min(1).max(1_000).optional(),
    ceiling: z.enum(['exhausted', 'lifted']).optional(),
    decide: z.object({ messageId: z.string().min(1).max(64), action: z.enum(CHAT_QUEUE_ACTIONS) }).strict().optional(),
  })
  .strict()
  .refine((b) => (b.mode === 'slow') === (b.ms !== undefined), { message: 'ms goes with mode slow, and only with it' })
  .refine((b) => b.target === undefined || b.mode !== undefined, { message: 'target needs a mode' })
  .refine((b) => b.next === undefined || b.verdict !== undefined, { message: 'next needs a verdict' })
  .refine((b) => b.mode !== undefined || b.verdict !== undefined || b.ceiling !== undefined || b.decide !== undefined, { message: 'nothing to do' });
type AiBody = z.infer<typeof ChatAiDoorBody>;

export const chatAiDoorRow: DoorRow = {
  key: 'chat-ai',
  method: 'POST',
  path: '/api/_test/chat/ai',
  body: ChatAiDoorBody,
  async handler(ctx) {
    const body = ctx.body as AiBody;
    const m = moderationOf(ctx.deps);
    const ai = testAiOf(m.layer);
    if (ai === undefined) return failure('unavailable', { reason: 'ai-fake-not-wired' });
    const chat = chatOf(ctx.deps);
    if (body.mode !== undefined) {
      const tasks = body.target === undefined || body.target === 'both' ? AI_TASKS : [body.target];
      for (const task of tasks) ai.setMode(task, body.mode, body.ms);
      await settleLayer(m, ai);
    }
    if (body.verdict !== undefined) {
      if (body.verdict === 'allow' && body.next === undefined) ai.setScore(null);
      else {
        const s = m.spend.settings();
        const t = chatThresholds(chat.mode, s) ?? { review: s.reviewThreshold, block: s.blockThreshold };
        const score = body.verdict === 'allow' ? 0 : body.verdict === 'block' ? 1 : (t.review + t.block) / 2;
        ai.setScore(score, body.next);
      }
    }
    if (body.ceiling === 'exhausted') await m.spend.setSpendForDoor('night', m.spend.settings().nightCeilingUsd);
    if (body.ceiling === 'lifted') {
      await m.spend.setSpendForDoor('night', 0);
      await m.spend.setSpendForDoor('month', 0);
    }
    let decided: Record<string, unknown> | undefined;
    if (body.decide !== undefined) {
      const r = await chat.ownerQueue.act(body.decide.messageId, body.decide.action);
      if (!r.ok) return failure('not_found', { reason: 'queue-item' });
      await chat.hold.settled();
      await chat.publisher.settled();
      decided = { messageId: body.decide.messageId, changed: r.changed, state: r.state, moderation: r.moderation };
    }
    return {
      ok: true,
      value: {
        ai: ai.state(),
        statuses: [m.layer.state('moderation'), m.layer.state('translation')],
        ceilingReached: m.spend.reached(),
        ...(decided === undefined ? {} : { decided }),
      },
    };
  },
};

/** The most sends one spike call makes. */
export const SPIKE_MAX_SENDS = 2_000;

export const ChatSpikeDoorBody = z
  .object({
    room: z.string().min(1).max(32),
    perMinute: z.number().int().min(1).max(6_000),
    authors: z.enum(['new', 'trusted']),
    seconds: z.number().int().min(1).max(120),
  })
  .strict()
  .refine((b) => Math.ceil((b.perMinute * b.seconds) / 60) <= SPIKE_MAX_SENDS, { message: `at most ${SPIKE_MAX_SENDS} sends` });
type SpikeBody = z.infer<typeof ChatSpikeDoorBody>;

/**
 * The text of the spike's `n`-th send. The run id is 8 hex characters and may be all digits; `spike <run> <n>` then
 * reads as a phone number (`PHONE` of the fallback filter, ≥ 9 digits/spaces) and every trusted send is hidden by the
 * filter's second check. A letter before the number keeps the digits apart.
 */
export const spikeText = (run: string, n: number): string => `spike ${run} n${n}`;

/** Sends at once within one second of the burst. */
const SPIKE_PARALLEL = 20;

export const chatSpikeDoorRow: DoorRow = {
  key: 'chat-spike',
  method: 'POST',
  path: '/api/_test/chat/spike',
  body: ChatSpikeDoorBody,
  async handler(ctx) {
    const { room, perMinute, authors, seconds } = ctx.body as SpikeBody;
    if (channelOfRoom(room) === null) return invalidRoom();
    const chat = chatOf(ctx.deps);
    const db = await chat.db();
    const total = Math.ceil((perMinute * seconds) / 60);
    const run = randomUUID().slice(0, 8);
    const flag = room.startsWith('country:') ? room.slice('country:'.length) : 'UA';
    const subjects = Array.from({ length: total }, (_, n) => `spike-${run}-${n + 1}`);
    const nicks = subjects.map((_, n) => `Spike${run}${n + 1}`.slice(0, 20));
    await db.query(
      `INSERT INTO profiles (subject_id, nick, nick_key, flag_code, settings, schedule, updated_at)
       SELECT s, n, k, $4, '{}'::jsonb, '{}'::text[], now() FROM unnest($1::text[], $2::text[], $3::text[]) AS t(s, n, k)
       ON CONFLICT (subject_id) DO NOTHING`,
      [subjects, nicks, nicks.map(nickKey), flag],
    );
    if (authors === 'trusted') {
      // Earlier ok messages (stored removed, a day back) so each subject passes the new-author rule.
      const { newAuthorMessages } = await chat.moderationSettings.read();
      const before = ctx.deps.clock.now() - 86_400_000;
      for (const [n, subject] of subjects.entries()) {
        for (let k = 0; k < newAuthorMessages; k++) {
          const row = { ...regularRow(room, before + k, { text: `spike ${run} earlier ${k + 1}`, nick: nicks[n]!, flagCode: flag }, `spike-${run}-${n + 1}`), subjectId: subject };
          const { row: stored } = await chat.messages.insert(db, row);
          await db.query('UPDATE chat_messages SET deleted_at = $2 WHERE id = $1', [stored.id, before + k]);
        }
      }
    }

    const sender = chatSendOf(ctx.deps);
    const accepted = { ok: 0, held: 0, hidden: 0 };
    const refused: Record<string, number> = {};
    const started = monotonicClock.now();
    let sent = 0;
    for (let second = 0; second < seconds; second++) {
      const upTo = Math.round((total * (second + 1)) / seconds);
      while (sent < upTo) {
        const batch = subjects.slice(sent, Math.min(upTo, sent + SPIKE_PARALLEL));
        const base = sent;
        sent += batch.length;
        const results = await Promise.all(
          batch.map((subject, i) =>
            sender.send({ subject, subjectKind: 'guest', device: `spike-${run}-${base + i + 1}`, edgeCountry: flag, room, text: spikeText(run, base + i + 1) }),
          ),
        );
        for (const r of results) {
          if (r.ok) accepted[r.value.moderation as keyof typeof accepted] += 1;
          else {
            const key = r.error.reason === undefined ? r.error.code : `${r.error.code}:${r.error.reason}`;
            refused[key] = (refused[key] ?? 0) + 1;
          }
        }
      }
      if (second < seconds - 1) await sleep(Math.max(0, started + (second + 1) * 1_000 - monotonicClock.now()));
    }
    // The burst alone (no seeding of trusted authors before it, no ticker pass after it).
    const burstMs = Math.round(monotonicClock.now() - started);
    // One ticker pass, so the spike (or its end) is judged and published even without the slow ticker in `test`.
    await chat.slowMode.tick(ctx.deps.clock.now());
    await chat.publisher.settled();
    return { ok: true, value: { room, sent, accepted, refused, burstMs, slowSeconds: await chat.slowMode.effective(db, room) } };
  },
};

export const chatDoors: readonly DoorRow[] = [chatAiDoorRow, chatFlushDoorRow, chatSeedDoorRow, chatSlowDoorRow, chatSpikeDoorRow, chatTrafficDoorRow];

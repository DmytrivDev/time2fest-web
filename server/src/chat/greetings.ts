/**
 * The greetings-counter observer (SPEC-15 [А9], AC-30, AC-31): isolated, behind `T2F_CHAT_CONFIG.greetingsCounter
 * .enabled`. It NEVER hides or delays a message: every greeting is published and stored by the send service. This
 * observer only remembers which (room, minute) saw a short non-pass message inside a midnight span; when the minute
 * is over (`tick`) or the `chat-flush` door forces it (`flush`, closes the current minute too) it counts the stored
 * messages of that room-minute from the database (identical normalised text, pass authors excluded, only messages
 * inside the span of their room's midnight) and publishes ONE `greetings-counter` row through the system interface
 * with the id `gc:<room>:<minute>` (insert DO NOTHING: one per room per minute across nodes). Counting from the
 * database, not from per-node memory, makes every node reach the same number. A failure only alarms nothing and is
 * retried at the next tick (the pending entry is kept).
 */
import { counterFor, greetingKey, midnightOf, wholeMinute, MINUTE_MS, type CountedGreeting } from '../domain/chat/greetings';
import { greetingsCounterId } from '../domain/chat/ids';
import type { ChatObserver, ChatObserverCtx } from './observers';

/** Per-process memory: room-minutes that may have a counter. Bounded by the minute rows that matter (span only). */
export interface GreetingsPending {
  entries: Map<string, { room: string; minute: number }>;
}

export const newGreetingsPending = (): GreetingsPending => ({ entries: new Map() });

const MESSAGES_MAX = 5_000;

async function closeMinute(room: string, minute: number, ctx: ChatObserverCtx): Promise<void> {
  const g = ctx.greetings;
  if (g === undefined) return;
  const from = minute * MINUTE_MS;
  const db = await g.db();
  const res = await db.query<{ text: string | null; flag_code: string | null; created_at: string | number }>(
    `SELECT text, flag_code, created_at FROM chat_messages
     WHERE room = $1 AND kind = 'regular' AND moderation = 'ok' AND created_at >= $2 AND created_at < $3
       AND NOT ('pass' = ANY(badges)) AND text IS NOT NULL
     ORDER BY created_at, id LIMIT ${MESSAGES_MAX}`,
    [room, from, from + MINUTE_MS],
  );
  const midnights = await g.midnights(ctx.now);
  const counted: CountedGreeting[] = [];
  for (const r of res.rows) {
    const key = greetingKey(r.text, g.config.maxLen);
    const createdAt = Number(r.created_at);
    if (key === null) continue;
    const m = midnightOf(room, createdAt, midnights, g.config);
    if (m === null) continue;
    counted.push({ key, flagCode: r.flag_code, createdAt, eventId: m.eventId });
  }
  const counter = counterFor(counted, g.config.threshold);
  if (counter === null) return;
  await g.system().publishSystem({
    room,
    kind: 'greetings-counter',
    payload: { count: counter.count, flagCodes: counter.flagCodes, eventId: counter.eventId },
    id: greetingsCounterId(room, minute),
    createdAt: counted[counted.length - 1]!.createdAt,
  });
}

/** Closes the pending minutes older than the current one (`all`: the current one too). */
async function close(now: number, ctx: ChatObserverCtx, all: boolean): Promise<void> {
  const g = ctx.greetings;
  if (g === undefined || !g.config.enabled) return;
  const current = wholeMinute(now);
  for (const [id, e] of [...g.pending.entries]) {
    if (!all && e.minute >= current) continue;
    await closeMinute(e.room, e.minute, ctx);
    g.pending.entries.delete(id);
  }
}

export const greetingsObserver: ChatObserver = {
  key: 'greetings-counter',
  async onAccepted(msg, ctx) {
    const g = ctx.greetings;
    if (g === undefined || !g.config.enabled) return;
    if (msg.kind !== 'regular' || msg.badges.includes('pass')) return;
    if (greetingKey(msg.text, g.config.maxLen) === null) return;
    if (midnightOf(msg.room, msg.createdAt, await g.midnights(msg.createdAt), g.config) === null) return;
    const minute = wholeMinute(msg.createdAt);
    g.pending.entries.set(`${msg.room}|${minute}`, { room: msg.room, minute });
  },
  tick: (now, ctx) => close(now, ctx, false),
  flush: (now, ctx) => close(now, ctx, true),
};

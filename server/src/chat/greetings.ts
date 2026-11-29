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
import type { GreetingsCounterConfig } from '../domain/chat/config';
import { counterFor, greetingKey, midnightOf, wholeMinute, MINUTE_MS, type CountedGreeting, type GreetingMidnight } from '../domain/chat/greetings';
import { greetingsCounterId } from '../domain/chat/ids';
import type { ChatObserver, ChatObserverCtx } from './observers';

/** Per-process memory: room-minutes that may have a counter. Bounded by the minute rows that matter (span only). */
export interface GreetingsPending {
  entries: Map<string, { room: string; minute: number }>;
}

/** What the composition gives the observer (A15-01): its own config and the season's midnight events. */
export interface GreetingsObserverPorts {
  config: GreetingsCounterConfig;
  /** Midnight events of the season (country + moment) at server time `at`. */
  midnights(at: number): Promise<readonly GreetingMidnight[]>;
}

/** The observer plus its pending room-minutes (exposed for tests). */
export type GreetingsObserver = ChatObserver & { readonly pending: GreetingsPending };

const MESSAGES_MAX = 5_000;

/**
 * The greetings observer over its own state (A15-01): pending room-minutes and a per-minute cache of the midnight
 * events (A15-05: the catalog is read at most once a minute, not per message).
 */
export function createGreetingsObserver(ports: GreetingsObserverPorts): GreetingsObserver {
  const g = ports.config;
  const pending: GreetingsPending = { entries: new Map() };
  let cached: { minute: number; events: readonly GreetingMidnight[] } | undefined;
  async function midnights(at: number): Promise<readonly GreetingMidnight[]> {
    const minute = wholeMinute(at);
    if (cached?.minute === minute) return cached.events;
    const events = await ports.midnights(at);
    cached = { minute, events };
    return events;
  }

  async function closeMinute(room: string, minute: number, ctx: ChatObserverCtx): Promise<void> {
    if (ctx.db === undefined || ctx.system === undefined || ctx.messages === undefined) return;
    const from = minute * MINUTE_MS;
    const rows = await ctx.messages.regularBetween(await ctx.db(), room, from, from + MINUTE_MS, 'pass', MESSAGES_MAX);
    const events = await midnights(ctx.now);
    const counted: CountedGreeting[] = [];
    for (const r of rows) {
      const key = greetingKey(r.text, g.maxLen);
      const createdAt = r.createdAt;
      if (key === null) continue;
      const m = midnightOf(room, createdAt, events, g);
      if (m === null) continue;
      counted.push({ key, flagCode: r.flagCode, createdAt, eventId: m.eventId });
    }
    const counter = counterFor(counted, g.threshold);
    if (counter === null) return;
    await ctx.system().publishSystem({
      room,
      kind: 'greetings-counter',
      payload: { count: counter.count, flagCodes: counter.flagCodes, eventId: counter.eventId },
      id: greetingsCounterId(room, minute),
      createdAt: counted[counted.length - 1]!.createdAt,
    });
  }

  /** Closes the pending minutes older than the current one (`all`: the current one too). */
  async function close(now: number, ctx: ChatObserverCtx, all: boolean): Promise<void> {
    if (!g.enabled) return;
    const current = wholeMinute(now);
    for (const [id, e] of [...pending.entries]) {
      if (!all && e.minute >= current) continue;
      await closeMinute(e.room, e.minute, ctx);
      pending.entries.delete(id);
    }
  }

  return {
    key: 'greetings-counter',
    pending,
    async onAccepted(msg) {
      if (!g.enabled) return;
      if (msg.kind !== 'regular' || msg.badges.includes('pass')) return;
      if (greetingKey(msg.text, g.maxLen) === null) return;
      if (midnightOf(msg.room, msg.createdAt, await midnights(msg.createdAt), g) === null) return;
      const minute = wholeMinute(msg.createdAt);
      pending.entries.set(`${msg.room}|${minute}`, { room: msg.room, minute });
    },
    tick: (now, ctx) => close(now, ctx, false),
    flush: (now, ctx) => close(now, ctx, true),
  };
}

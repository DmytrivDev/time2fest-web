/**
 * Aggregated reaction updates (SPEC-15 W13, [П-3]; AC-16, AC-24, NFR-3). A reaction never publishes directly: it
 * marks its message dirty on the node that accepted it. Every tick (250 ms) the node takes its dirty ids and, for
 * each one, publishes ONE `update {id, patch:{reactions}}` with the current counts read from `chat_reactions`:
 * - only after the message's own `messages` event settled (`published_at IS NOT NULL`, written by the publisher of
 *   whichever node published it) — so an `update` never precedes its message, across nodes too (AC-16);
 * - at most one `update` per message in flight per node: a message whose previous `update` is still in a batch
 *   stays dirty until that batch settles (≤1 per message per batch, AC-24);
 * - at most one node per message per tick window: a claim `chat:upd:<id>:<window>` in the fast store; the loser
 *   keeps the id dirty for the next tick, so its reaction is never lost. Redis down → the claim counts as won
 *   (memory fallback: a single node needs no claim).
 * Dirty ids that cannot become publishable (hidden, deleted, gone, or still unpublished after `DIRTY_MAX_AGE_MS`)
 * are dropped; history still shows the right counts.
 */
import type { Clock, FastStore } from '../ports';
import type { RightsQuery } from '../rights/ports';
import type { ChatPublisher } from './publisher';
import type { ReactionStore } from './ports';
import type { ChatMessageStore } from './store';
import { broadcastReactions } from './wire';

/** The update ticker's period (a batch window is 300 ms, flushes ≥250 ms apart). */
export const UPDATE_TICK_MS = 250;
/** A dirty id whose message is still unpublished after this long is dropped. */
export const DIRTY_MAX_AGE_MS = 30_000;
/** Ids handled in one tick at most (the rest wait for the next one). */
export const UPDATE_TICK_MAX_IDS = 500;

export interface ChatUpdatesDeps {
  db: () => Promise<RightsQuery>;
  messages: Pick<ChatMessageStore, 'publishStates'>;
  reactions: Pick<ReactionStore, 'counts'>;
  publisher: Pick<ChatPublisher, 'publishUpdate'>;
  fast: () => FastStore;
  clock: Clock;
  /** Distinguishes this node in the claim value (diagnostics only). */
  nodeId: string;
}

export interface TickResult {
  published: number;
  /** Still dirty: unpublished message, update in flight, or claim lost. */
  deferred: number;
  dropped: number;
}

export interface ChatUpdates {
  /** Marks the message dirty (after a reaction was set or removed). */
  markDirty(room: string, messageId: string, now: number): void;
  /** One tick at `now`; overlapping calls share the running tick. */
  tick(now: number): Promise<TickResult>;
  /** Dirty ids waiting (tests). */
  pending(): number;
  /** Forgets every dirty id and in-flight mark (tests). */
  clear(): void;
}

interface Dirty {
  room: string;
  since: number;
}

export function createChatUpdates(deps: ChatUpdatesDeps): ChatUpdates {
  const dirty = new Map<string, Dirty>();
  const inFlight = new Set<string>();
  let running: Promise<TickResult> | undefined;

  async function claim(id: string, window: number): Promise<boolean> {
    try {
      return await deps.fast().setIfAbsent(`chat:upd:${id}:${window}`, deps.nodeId, UPDATE_TICK_MS * 4);
    } catch {
      return true;
    }
  }

  async function runTick(now: number): Promise<TickResult> {
    const result: TickResult = { published: 0, deferred: 0, dropped: 0 };
    const candidates: string[] = [];
    for (const id of dirty.keys()) {
      if (inFlight.has(id)) {
        result.deferred++;
        continue;
      }
      candidates.push(id);
      if (candidates.length >= UPDATE_TICK_MAX_IDS) break;
    }
    if (candidates.length === 0) return result;
    const db = await deps.db();
    const states = await deps.messages.publishStates(db, candidates);
    const window = Math.floor(now / UPDATE_TICK_MS);
    const ready: { id: string; room: string }[] = [];
    for (const id of candidates) {
      const entry = dirty.get(id);
      if (entry === undefined) continue;
      const state = states.get(id);
      if (state === undefined || state.deletedAt !== null || state.moderation !== 'ok') {
        dirty.delete(id);
        result.dropped++;
        continue;
      }
      if (state.publishedAt === null) {
        if (now - entry.since > DIRTY_MAX_AGE_MS) {
          dirty.delete(id);
          result.dropped++;
        } else result.deferred++;
        continue;
      }
      if (!(await claim(id, window))) {
        result.deferred++;
        continue;
      }
      // Taken before the counts are read: a reaction arriving from here on marks the id dirty again.
      dirty.delete(id);
      ready.push({ id, room: state.room });
    }
    if (ready.length === 0) return result;
    const counts = await deps.reactions.counts(db, ready.map((r) => r.id));
    for (const { id, room } of ready) {
      inFlight.add(id);
      const status = await deps.publisher.publishUpdate(room, id, broadcastReactions(counts.get(id)), window, () => inFlight.delete(id));
      if (status === 'failed') inFlight.delete(id);
      else result.published++;
    }
    return result;
  }

  return {
    markDirty(room, messageId, now) {
      if (!dirty.has(messageId)) dirty.set(messageId, { room, since: now });
    },
    tick(now) {
      running ??= runTick(now).finally(() => {
        running = undefined;
      });
      return running;
    },
    pending: () => dirty.size,
    clear() {
      dirty.clear();
      inFlight.clear();
    },
  };
}

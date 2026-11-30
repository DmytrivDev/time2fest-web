/**
 * Chat moderation metrics (SPEC-16 AC-54, W38), application ring: `chat.moderationQueue` = open + auto-hidden queue
 * items (all of them, not the owner list's first 100), `chat.held` = held rows not yet decided and their oldest age.
 * Read on demand by the ops overview (`adapters/overviewSources.ts`, block `moderation.chat`); no module state, the
 * instant comes from the caller's server clock (NFR-7).
 */
import { OPEN_QUEUE_STATES } from '../domain/chat/queue';
import type { RightsQuery } from '../rights/ports';
import type { HoldStore } from './ports';

export interface ChatModerationMetrics {
  /** `chat.moderationQueue`: items in `open` or `auto-hidden`. */
  moderationQueue: number;
  /** `chat.held`: held rows waiting for a decision. */
  held: number;
  /** Age of the oldest held row, ms; null when none. */
  oldestHeldAgeMs: number | null;
}

export async function readChatModerationMetrics(
  db: RightsQuery,
  holds: Pick<HoldStore, 'stats'>,
  now: number,
): Promise<ChatModerationMetrics> {
  const queue = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM chat_queue WHERE state = ANY($1::text[])`, [OPEN_QUEUE_STATES]);
  const held = await holds.stats(db);
  return {
    moderationQueue: Number(queue.rows[0]?.n ?? 0),
    held: held.count,
    oldestHeldAgeMs: held.oldestHeldAt === null ? null : Math.max(0, now - held.oldestHeldAt),
  };
}

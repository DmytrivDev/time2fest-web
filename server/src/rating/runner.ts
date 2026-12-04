/**
 * SPEC-19 rating snapshot runner (W46; AC-48, AC-49, [А17]). One ticker per process calls `tick(now)` every 5 s on the
 * SERVER clock; a tick runs under a lease in the fast store (one node at a time), and the decision itself is taken
 * under `SELECT … FOR UPDATE` of the season's `rating_state` row, so two nodes never publish the same change twice.
 *
 * - Snapshot (AC-48): when the current season is dirty (a vote, merge or erase set `dirty_since`, PB3) and the last
 *   publication is at least `RATING_PUBLISH_EVERY_MS` (45 s) old, the flag is cleared and the board's `{rows,
 *   totalVotes}` go to the public `rating` channel. With a 5 s tick the gaps are 45–50 s: never more often than 30 s,
 *   never rarer than 60 s while votes change. No change → no publication. A failed publication restores the flag.
 * - Leader (AC-49, EC-14): the first voted row is the leader. A `rating-leader` system message goes to the world room
 *   when the leader differs from the last announced one and the last message is at least an hour old; a change inside
 *   the hour is not announced on its own — the next message carries the leader of its moment. When votes stop inside
 *   the hour, the leader is re-checked once after the hour (the board changed since the last message).
 * Texts are the client's: the message carries data only (event id, city, flag, score).
 */
import type { RatingBoard } from '@time2fest/contracts';
import type { FastStore } from '../ports';
import type { RightsDb } from '../rights/ports';

export const RATING_TICK_MS = 5_000;
/** Spacing of snapshots while votes change (AC-48: within 30–60 s with the 5 s tick). */
export const RATING_PUBLISH_EVERY_MS = 45_000;
/** At most one leader message per hour (AC-49). */
export const RATING_LEADER_EVERY_MS = 3_600_000;
const LEASE_KEY = 'rating:lease:snapshot';
const LEASE_TTL_MS = 60_000;
/** The chat room of leader messages (the world room). */
export const RATING_LEADER_ROOM = 'world';

export type RatingTickResult = 'busy' | 'idle' | 'published' | 'failed';

export interface RatingLeaderInfo {
  city: string;
  flagCode: string;
}

export interface RatingRunnerDeps {
  db: () => Promise<RightsDb>;
  fast: () => FastStore;
  holderId: string;
  /** Current season key at `now` (empty = no season) and the city/flag of an event for the leader message. */
  catalog(now: number): Promise<{ season: string; leaderInfo(eventId: string): RatingLeaderInfo }>;
  /** The public board of the current season (PB3 `service.board`). */
  board(): Promise<RatingBoard>;
  /** Publishes the snapshot envelope on the `rating` channel; `false` = not delivered. Absent without realtime. */
  publish?: (envelope: { type: 'rating'; id: string; data: { rows: RatingBoard['rows']; totalVotes: number } }) => Promise<boolean>;
  /** `chatSystemOf(deps).publishSystem` (idempotent by id). */
  publishSystem(input: { room: string; kind: string; payload: Record<string, unknown>; id: string; createdAt: number }): Promise<{ created: boolean }>;
  log: { info(fields: Record<string, unknown>): void; warn(fields: Record<string, unknown>): void };
}

export interface RatingTickOutcome {
  result: RatingTickResult;
  /** A snapshot went out on this tick. */
  published: boolean;
  /** The leader message this tick inserted (its event), if any. */
  leader?: string;
}

export interface RatingRunner {
  tick(now: number): Promise<RatingTickOutcome>;
}

type StateRow = {
  dirty_since: string | null;
  last_publish_at: string | null;
  leader_event: string | null;
  leader_msg_at: string | null;
};

const num = (v: string | null): number | null => (v === null ? null : Number(v));
/** `at` is at least `every` before `now`; a clock moved back (at > now) counts as due. */
const due = (at: number | null, now: number, every: number): boolean => at === null || now - at >= every || at > now;

export function createRatingRunner(deps: RatingRunnerDeps): RatingRunner {
  /** The publication this process already re-checked the leader for (the «votes stopped inside the hour» path). */
  let leaderCheckedFor: number | null = null;

  async function announce(season: string, board: RatingBoard, state: StateRow, now: number, info: (id: string) => RatingLeaderInfo): Promise<string | undefined> {
    const top = board.rows[0];
    if (top === undefined || top.votes <= 0) return undefined;
    if (top.eventId === state.leader_event) return undefined;
    if (!due(num(state.leader_msg_at), now, RATING_LEADER_EVERY_MS)) return undefined;
    const { city, flagCode } = info(top.eventId);
    const id = `rl:${season}:${now}`.slice(0, 64);
    await deps.publishSystem({
      room: RATING_LEADER_ROOM,
      kind: 'rating-leader',
      payload: { eventId: top.eventId, city, flagCode, score: Math.max(0, Math.round(top.score * 10) / 10) },
      id,
      createdAt: now,
    });
    const db = await deps.db();
    await db.query('UPDATE rating_state SET leader_event = $2, leader_msg_at = $3 WHERE season = $1', [season, top.eventId, now]);
    deps.log.info({ event: 'rating_leader', eventId: top.eventId });
    return top.eventId;
  }

  async function run(now: number): Promise<RatingTickOutcome> {
    const view = await deps.catalog(now);
    if (view.season === '') return { result: 'idle', published: false };
    const season = view.season;
    const db = await deps.db();
    // Claim: clear the flag and stamp the publication in one transaction (a vote after it sets the flag again).
    const claim = await db.tx(async (q) => {
      const res = await q.query<StateRow>('SELECT dirty_since, last_publish_at, leader_event, leader_msg_at FROM rating_state WHERE season = $1 FOR UPDATE', [season]);
      const row = res.rows[0];
      if (row === undefined || row.dirty_since === null || !due(num(row.last_publish_at), now, RATING_PUBLISH_EVERY_MS)) return { claimed: false as const, row };
      await q.query('UPDATE rating_state SET dirty_since = NULL, last_publish_at = $2 WHERE season = $1', [season, now]);
      return { claimed: true as const, row };
    });
    const state = claim.row;

    if (!claim.claimed) {
      // Votes stopped inside the hour after a leader message: one re-check after the hour for this publication.
      const last = state === undefined ? null : num(state.last_publish_at);
      const msgAt = state === undefined ? null : num(state.leader_msg_at);
      if (state === undefined || last === null || msgAt === null || last <= msgAt || last === leaderCheckedFor) return { result: 'idle', published: false };
      if (!due(msgAt, now, RATING_LEADER_EVERY_MS)) return { result: 'idle', published: false };
      leaderCheckedFor = last;
      const leader = await announce(season, await deps.board(), state, now, view.leaderInfo);
      return { result: 'idle', published: false, ...(leader !== undefined ? { leader } : {}) };
    }

    const restore = async () => {
      await db.query('UPDATE rating_state SET dirty_since = COALESCE(dirty_since, $2), last_publish_at = $3 WHERE season = $1', [season, num(claim.row.dirty_since), num(claim.row.last_publish_at)]);
    };
    let board: RatingBoard;
    try {
      board = await deps.board();
      if (deps.publish !== undefined) {
        const ok = await deps.publish({ type: 'rating', id: `rating:${season}:${now}`.slice(0, 64), data: { rows: board.rows, totalVotes: board.totalVotes } });
        if (!ok) throw new Error('rating: snapshot not delivered');
      }
    } catch (err) {
      await restore().catch(() => undefined);
      deps.log.warn({ event: 'rating_snapshot', result: 'failed', err });
      return { result: 'failed', published: false };
    }
    deps.log.info({ event: 'metric', metric: 'rating.snapshot', rows: board.rows.length, totalVotes: board.totalVotes });
    let leader: string | undefined;
    try {
      leader = await announce(season, board, claim.row, now, view.leaderInfo);
    } catch (err) {
      deps.log.warn({ event: 'rating_leader', result: 'failed', err });
    }
    return { result: 'published', published: true, ...(leader !== undefined ? { leader } : {}) };
  }

  return {
    async tick(now) {
      const fast = deps.fast();
      if (!(await fast.setIfAbsent(LEASE_KEY, deps.holderId, LEASE_TTL_MS))) return { result: 'busy', published: false };
      try {
        return await run(now);
      } catch (err) {
        deps.log.warn({ event: 'rating_tick', result: 'failed', err });
        return { result: 'failed', published: false };
      } finally {
        await fast.del(LEASE_KEY).catch(() => undefined);
      }
    },
  };
}

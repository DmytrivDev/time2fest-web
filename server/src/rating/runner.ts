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
 *
 * Review fixes B: the state row is reached only through `RatingStateStore` (A19-24); the lease is released only by
 * its holder (compare-and-delete, A19-21/S19-24); the leader message is taken in SQL before it is posted
 * (`claimLeader`: one node wins) and its id is deterministic per season, leader and hour, so a repeat is deduplicated
 * by `publishSystem`. A vote is a lock-free single statement (A19-20) that may, in a millisecond race with the claim,
 * leave the flag clear; so one check runs `RATING_VERIFY_AFTER_MS` after each publication: when the board differs
 * from the published one and nothing set the flag, the flag is set again.
 */
import { createHash } from 'node:crypto';
import type { RatingBoard } from '@time2fest/contracts';
import type { FastStore } from '../ports';
import type { RatingStateRow, RatingStateStore } from './ports';

export const RATING_TICK_MS = 5_000;
/** Spacing of snapshots while votes change (AC-48: within 30–60 s with the 5 s tick). */
export const RATING_PUBLISH_EVERY_MS = 45_000;
/** At most one leader message per hour (AC-49). */
export const RATING_LEADER_EVERY_MS = 3_600_000;
/** The board is compared with the published one this long after a publication (votes in flight have committed). */
export const RATING_VERIFY_AFTER_MS = 5_000;
const LEASE_KEY = 'rating:lease:snapshot';
const LEASE_TTL_MS = 60_000;
const VERIFY_KEY = (season: string) => `rating:verify:${season}`;
const VERIFY_TTL_MS = 600_000;
/** The chat room of leader messages (the world room). */
export const RATING_LEADER_ROOM = 'world';

export type RatingTickResult = 'busy' | 'idle' | 'published' | 'failed';

export interface RatingLeaderInfo {
  city: string;
  flagCode: string;
}

export interface RatingRunnerDeps {
  state: RatingStateStore;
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

/** `at` is at least `every` before `now`; a clock moved back (at > now) counts as due. */
const due = (at: number | null, now: number, every: number): boolean => at === null || now - at >= every || at > now;

/** What a snapshot shows: rows (event, votes, mean) in order. */
const boardDigestOf = (board: RatingBoard): string => board.rows.map((r) => `${r.eventId}:${r.votes}:${r.mean}`).join('|');

/** The leader message id: one per season, leader and hour (two nodes or a retry → the same id, deduplicated). */
export function leaderMessageId(season: string, eventId: string, now: number): string {
  const raw = `rl:${season}:${eventId}:${Math.floor(now / RATING_LEADER_EVERY_MS)}`;
  return raw.length <= 64 ? raw : `rl:${createHash('sha256').update(raw).digest('hex').slice(0, 40)}`;
}

export function createRatingRunner(deps: RatingRunnerDeps): RatingRunner {
  /** The publication this process already re-checked the leader for (the «votes stopped inside the hour» path). */
  let leaderCheckedFor: number | null = null;

  async function announce(season: string, board: RatingBoard, state: RatingStateRow, now: number, info: (id: string) => RatingLeaderInfo): Promise<string | undefined> {
    const top = board.rows[0];
    if (top === undefined || top.votes <= 0) return undefined;
    if (top.eventId === state.leaderEvent) return undefined;
    if (!due(state.leaderMsgAt, now, RATING_LEADER_EVERY_MS)) return undefined;
    // The decision is taken in SQL: of two nodes only one gets the row (S19-24).
    if (!(await deps.state.claimLeader(season, top.eventId, now, RATING_LEADER_EVERY_MS))) return undefined;
    const { city, flagCode } = info(top.eventId);
    try {
      await deps.publishSystem({
        room: RATING_LEADER_ROOM,
        kind: 'rating-leader',
        payload: { eventId: top.eventId, city, flagCode, score: Math.max(0, Math.round(top.score * 10) / 10) },
        id: leaderMessageId(season, top.eventId, now),
        createdAt: now,
      });
    } catch (err) {
      await deps.state.restoreLeader(season, state, now).catch(() => undefined);
      throw err;
    }
    deps.log.info({ event: 'rating_leader', eventId: top.eventId });
    return top.eventId;
  }

  /** The check after a publication: a vote the claim raced with is published by the next due tick. */
  async function verify(season: string, now: number): Promise<void> {
    const fast = deps.fast();
    const raw = await fast.get(VERIFY_KEY(season)).catch(() => null);
    if (raw === null) return;
    let mark: { at: number; fp: string };
    try {
      mark = JSON.parse(raw) as { at: number; fp: string };
    } catch {
      await fast.del(VERIFY_KEY(season)).catch(() => undefined);
      return;
    }
    if (now >= mark.at && now - mark.at < RATING_VERIFY_AFTER_MS) return;
    await fast.del(VERIFY_KEY(season)).catch(() => undefined);
    if (boardDigestOf(await deps.board()) !== mark.fp) {
      await deps.state.markDirty(season, now);
      deps.log.info({ event: 'metric', metric: 'rating.snapshot-missed' });
    }
  }

  async function run(now: number): Promise<RatingTickOutcome> {
    const view = await deps.catalog(now);
    if (view.season === '') return { result: 'idle', published: false };
    const season = view.season;
    // Claim: clear the flag and stamp the publication in one transaction (a vote after it sets the flag again).
    const claim = await deps.state.claim(season, now, RATING_PUBLISH_EVERY_MS);
    const state = claim.row;

    if (!claim.claimed) {
      if (state !== undefined && state.dirtySince === null) await verify(season, now);
      // Votes stopped inside the hour after a leader message: one re-check after the hour for this publication.
      const last = state?.lastPublishAt ?? null;
      const msgAt = state?.leaderMsgAt ?? null;
      if (state === undefined || last === null || msgAt === null || last <= msgAt || last === leaderCheckedFor) return { result: 'idle', published: false };
      if (!due(msgAt, now, RATING_LEADER_EVERY_MS)) return { result: 'idle', published: false };
      leaderCheckedFor = last;
      const leader = await announce(season, await deps.board(), state, now, view.leaderInfo);
      return { result: 'idle', published: false, ...(leader !== undefined ? { leader } : {}) };
    }

    const row = claim.row!;
    let board: RatingBoard;
    try {
      board = await deps.board();
      if (deps.publish !== undefined) {
        const ok = await deps.publish({ type: 'rating', id: `rating:${season}:${now}`.slice(0, 64), data: { rows: board.rows, totalVotes: board.totalVotes } });
        if (!ok) throw new Error('rating: snapshot not delivered');
      }
    } catch (err) {
      await deps.state.restore(season, row).catch(() => undefined);
      deps.log.warn({ event: 'rating_snapshot', result: 'failed', err });
      return { result: 'failed', published: false };
    }
    await deps
      .fast()
      .set(VERIFY_KEY(season), JSON.stringify({ at: now, fp: boardDigestOf(board) }), VERIFY_TTL_MS)
      .catch(() => undefined);
    deps.log.info({ event: 'metric', metric: 'rating.snapshot', rows: board.rows.length, totalVotes: board.totalVotes });
    let leader: string | undefined;
    try {
      leader = await announce(season, board, row, now, view.leaderInfo);
    } catch (err) {
      deps.log.warn({ event: 'rating_leader', result: 'failed', err });
    }
    return { result: 'published', published: true, ...(leader !== undefined ? { leader } : {}) };
  }

  /** Only the holder releases the lease (a tick slower than the TTL must not free another node's lease). */
  async function release(fast: FastStore): Promise<void> {
    if (fast.delIfEquals !== undefined) {
      await fast.delIfEquals(LEASE_KEY, deps.holderId);
      return;
    }
    if ((await fast.get(LEASE_KEY)) === deps.holderId) await fast.del(LEASE_KEY);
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
        await release(fast).catch(() => undefined);
      }
    },
  };
}

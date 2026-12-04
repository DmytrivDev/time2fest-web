/**
 * SPEC-19 rating storage (W43, P-3): raw SQL over the rights pool. Every write that changes the totals (a vote, a merge,
 * an erase) sets `rating_state.dirty_since`, so the snapshot runner (PB4) sees it.
 *
 * A vote is ONE autocommit statement (A19-20): the vote upsert plus `UPDATE rating_state … WHERE dirty_since IS NULL`.
 * While the flag is already set the update matches no row and takes no lock, so votes do not queue on the season's
 * single state row; only the first vote after each publication writes it. The rare vote whose statement saw the flag
 * set just before the runner cleared it is caught by the runner's check after each publication (`runner.ts`).
 */
import type { Stars } from '@time2fest/contracts';
import type { RightsDb, RightsQuery } from '../rights/ports';
import type { RatingExport, RatingStateRow, RatingStateStore, RatingStore } from './ports';

const MARK_DIRTY = `INSERT INTO rating_state (season, dirty_since) VALUES ($1, $2)
  ON CONFLICT (season) DO UPDATE SET dirty_since = COALESCE(rating_state.dirty_since, EXCLUDED.dirty_since)`;

async function markDirty(q: RightsQuery, season: string, now: number): Promise<void> {
  await q.query(MARK_DIRTY, [season, now]);
}

/**
 * The vote and the flag in one statement. The season's row is created by the first vote (a guarded insert: no row
 * lock once it exists); afterwards only a clear flag is written.
 */
const VOTE_SQL = `WITH v AS (
    INSERT INTO rating_votes (subject, season, event_id, stars, voted_at) VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (subject, season, event_id) DO UPDATE SET stars = EXCLUDED.stars, voted_at = EXCLUDED.voted_at
    RETURNING 1
  ), s AS (
    INSERT INTO rating_state (season, dirty_since) SELECT $2, $5 WHERE NOT EXISTS (SELECT 1 FROM rating_state WHERE season = $2)
    ON CONFLICT (season) DO NOTHING
  )
  UPDATE rating_state SET dirty_since = $5 WHERE season = $2 AND dirty_since IS NULL AND EXISTS (SELECT 1 FROM v)`;

export function createRatingStore(db: () => Promise<RightsDb>): RatingStore {
  return {
    async upsertVote(subject, season, eventId, stars, now) {
      await (await db()).query(VOTE_SQL, [subject, season, eventId, stars, now]);
    },

    async totals(season) {
      const res = await (await db()).query<{ event_id: string; votes: string; sum: string }>(
        'SELECT event_id, count(*)::text AS votes, sum(stars)::text AS sum FROM rating_votes WHERE season = $1 GROUP BY event_id ORDER BY event_id',
        [season],
      );
      return res.rows.map((r) => ({ eventId: r.event_id, votes: Number(r.votes), sum: Number(r.sum) }));
    },

    async mine(subject, season) {
      const res = await (await db()).query<{ event_id: string; stars: number }>('SELECT event_id, stars FROM rating_votes WHERE subject = $1 AND season = $2', [subject, season]);
      const out: Record<string, Stars> = {};
      for (const r of res.rows) out[r.event_id] = Number(r.stars) as Stars;
      return out;
    },

    async mergeInto(from, to, now) {
      if (from === to) return 0;
      return (await db()).tx(async (q) => {
        const seasons = await q.query<{ season: string }>('SELECT DISTINCT season FROM rating_votes WHERE subject = $1', [from]);
        if (seasons.rows.length === 0) return 0;
        // The later vote wins; on equal times the account's own stays.
        const moved = await q.query(
          `INSERT INTO rating_votes (subject, season, event_id, stars, voted_at)
           SELECT $2, season, event_id, stars, voted_at FROM rating_votes WHERE subject = $1
           ON CONFLICT (subject, season, event_id) DO UPDATE SET stars = EXCLUDED.stars, voted_at = EXCLUDED.voted_at
             WHERE EXCLUDED.voted_at > rating_votes.voted_at`,
          [from, to],
        );
        await q.query('DELETE FROM rating_votes WHERE subject = $1', [from]);
        for (const s of seasons.rows) await markDirty(q, s.season, now);
        return moved.rowCount ?? 0;
      });
    },

    async exportFor(subject): Promise<RatingExport> {
      const res = await (await db()).query<{ season: string; event_id: string; stars: number; voted_at: string }>(
        'SELECT season, event_id, stars, voted_at::text AS voted_at FROM rating_votes WHERE subject = $1 ORDER BY season, event_id',
        [subject],
      );
      return { votes: res.rows.map((r) => ({ season: r.season, eventId: r.event_id, stars: Number(r.stars), votedAt: Number(r.voted_at) })) };
    },

    async eraseFor(subject, now) {
      return (await db()).tx(async (q) => {
        const gone = await q.query<{ season: string }>('DELETE FROM rating_votes WHERE subject = $1 RETURNING season', [subject]);
        for (const season of new Set(gone.rows.map((r) => r.season))) await markDirty(q, season, now);
        return { votes: gone.rowCount ?? 0 };
      });
    },
  };
}

type StateSql = { dirty_since: string | null; last_publish_at: string | null; leader_event: string | null; leader_msg_at: string | null };
const num = (v: string | null): number | null => (v === null ? null : Number(v));
const stateOf = (r: StateSql): RatingStateRow => ({
  dirtySince: num(r.dirty_since),
  lastPublishAt: num(r.last_publish_at),
  leaderEvent: r.leader_event,
  leaderMsgAt: num(r.leader_msg_at),
});
/** `at` is at least `every` before `now`; a clock moved back (at > now) counts as due. */
const isDue = (at: number | null, now: number, every: number): boolean => at === null || now - at >= every || at > now;

/** The snapshot runner's state of a season (`rating_state`, A19-24). */
export function createRatingStateStore(db: () => Promise<RightsDb>): RatingStateStore {
  return {
    async claim(season, now, everyMs) {
      return (await db()).tx(async (q) => {
        const res = await q.query<StateSql>(
          'SELECT dirty_since::text AS dirty_since, last_publish_at::text AS last_publish_at, leader_event, leader_msg_at::text AS leader_msg_at FROM rating_state WHERE season = $1 FOR UPDATE',
          [season],
        );
        const raw = res.rows[0];
        const row = raw === undefined ? undefined : stateOf(raw);
        if (row === undefined || row.dirtySince === null || !isDue(row.lastPublishAt, now, everyMs)) return { claimed: false, row };
        await q.query('UPDATE rating_state SET dirty_since = NULL, last_publish_at = $2 WHERE season = $1', [season, now]);
        return { claimed: true, row };
      });
    },

    async restore(season, row) {
      await (await db()).query('UPDATE rating_state SET dirty_since = COALESCE(dirty_since, $2), last_publish_at = $3 WHERE season = $1', [
        season,
        row.dirtySince,
        row.lastPublishAt,
      ]);
    },

    async markDirty(season, now) {
      await (await db()).query(MARK_DIRTY, [season, now]);
    },

    async claimLeader(season, eventId, now, everyMs) {
      const res = await (await db()).query(
        `UPDATE rating_state SET leader_event = $2, leader_msg_at = $3
         WHERE season = $1 AND leader_event IS DISTINCT FROM $2
           AND (leader_msg_at IS NULL OR $3 - leader_msg_at >= $4 OR leader_msg_at > $3)
         RETURNING 1`,
        [season, eventId, now, everyMs],
      );
      return (res.rowCount ?? 0) > 0;
    },

    async restoreLeader(season, prev, claimedAt) {
      await (await db()).query('UPDATE rating_state SET leader_event = $2, leader_msg_at = $3 WHERE season = $1 AND leader_msg_at = $4', [
        season,
        prev.leaderEvent,
        prev.leaderMsgAt,
        claimedAt,
      ]);
    },
  };
}

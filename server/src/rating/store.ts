/**
 * SPEC-19 rating storage (W43, P-3): raw SQL over the rights pool. Every write that changes the totals (a vote, a merge,
 * an erase) sets `rating_state.dirty_since` in the same transaction, so the snapshot runner (PB4) sees it.
 */
import type { Stars } from '@time2fest/contracts';
import type { RightsDb, RightsQuery } from '../rights/ports';
import type { RatingExport, RatingStore } from './ports';

const MARK_DIRTY = `INSERT INTO rating_state (season, dirty_since) VALUES ($1, $2)
  ON CONFLICT (season) DO UPDATE SET dirty_since = COALESCE(rating_state.dirty_since, EXCLUDED.dirty_since)`;

async function markDirty(q: RightsQuery, season: string, now: number): Promise<void> {
  await q.query(MARK_DIRTY, [season, now]);
}

export function createRatingStore(db: () => Promise<RightsDb>): RatingStore {
  return {
    async upsertVote(subject, season, eventId, stars, now) {
      await (await db()).tx(async (q) => {
        await q.query(
          `INSERT INTO rating_votes (subject, season, event_id, stars, voted_at) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (subject, season, event_id) DO UPDATE SET stars = EXCLUDED.stars, voted_at = EXCLUDED.voted_at`,
          [subject, season, eventId, stars, now],
        );
        await markDirty(q, season, now);
      });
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

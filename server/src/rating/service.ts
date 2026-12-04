/**
 * SPEC-19 rating service (W43, P-10): the vote path and the board.
 * Order of a vote (AC-41 ... AC-46): known event of the season (`not_found`) -> rateable (`forbidden/not-rated`) ->
 * stamp of the subject (`forbidden/no-stamp`) -> window by the SERVER clock with Δ (`conflict/not-open|closed`) ->
 * upsert. Stars are checked by the route's schema. Metrics `rating.votes{result}` are log lines (NFR-11). A valid vote may also be refused by the per-client gate
 * (`admit`, S19-21) with `rate_limited`.
 * The board is computed from the stored totals: rows of every rateable event of the season (zero votes last).
 */
import type { MineVotes, RatingAggregate, RatingBoard, RatingVoteReason, Stars } from '@time2fest/contracts';
import { globalMeanOf, placeRows, voteWindow, weightedScore } from '@time2fest/rules/rating';
import { SERVER_CLOCK_TOLERANCE_MS } from '@time2fest/rules/time';
import type { RatingCatalogView, RatingClock, RatingLog, RatingStore } from './ports';

export interface RatingServiceDeps {
  store: RatingStore;
  catalog(now: number): Promise<RatingCatalogView>;
  hasStamp(subject: string, season: string, eventId: string): Promise<boolean>;
  clock: RatingClock;
  log: RatingLog;
}

export type VoteOutcome =
  | { ok: true; eventId: string; stars: Stars }
  | { ok: false; code: 'not_found' }
  | { ok: false; code: 'rate_limited'; retryAfterMs: number }
  | { ok: false; code: 'forbidden' | 'conflict'; reason: RatingVoteReason };

/**
 * The per-client gate of a valid vote (S19-21), asked right before the write: `undefined` = admitted, otherwise the
 * time until the client's window ends. Guests keep their full weight (owner decision); the gate only bounds how many
 * distinct voters one client brings to one event.
 */
export type RatingVoteAdmit = (season: string, eventId: string) => Promise<{ retryAfterMs: number } | undefined>;

export interface RatingService {
  vote(subject: string, eventId: string, stars: Stars, admit?: RatingVoteAdmit): Promise<VoteOutcome>;
  board(): Promise<RatingBoard>;
  mine(subject: string): Promise<MineVotes>;
}

/** The board of the totals: voted rows ranked by `placeRows`, rateable events without votes after them. */
export function boardOf(view: RatingCatalogView, totals: readonly { eventId: string; votes: number; sum: number }[], now: number): RatingBoard {
  const voted = totals.filter((t) => t.votes > 0 && view.events.get(t.eventId)?.rateable === true).map((t) => ({ eventId: t.eventId, votes: t.votes, mean: t.sum / t.votes }));
  const globalMean = globalMeanOf(voted);
  const rows: RatingAggregate[] = placeRows(voted, globalMean);
  const seen = new Set(voted.map((v) => v.eventId));
  const empty = [...view.events].filter(([id, e]) => e.rateable && !seen.has(id)).map(([id]) => id).sort();
  for (const eventId of empty) rows.push({ eventId, mean: 0, votes: 0, score: weightedScore(0, 0, globalMean), place: rows.length + 1 });
  return {
    rows,
    totalVotes: voted.reduce((n, v) => n + v.votes, 0),
    closeAt: Number.isFinite(view.closeAt) ? view.closeAt : 0,
    closed: Number.isFinite(view.closeAt) && now >= view.closeAt + SERVER_CLOCK_TOLERANCE_MS,
  };
}

export function createRatingService(deps: RatingServiceDeps): RatingService {
  const { store, catalog, hasStamp, clock, log } = deps;
  const metric = (result: string) => {
    try {
      log.info({ event: 'metric', metric: 'rating.votes', result });
    } catch {
      // metrics never break a vote
    }
  };
  return {
    async vote(subject, eventId, stars, admit) {
      const now = clock.now();
      const view = await catalog(now);
      const event = view.season === '' ? undefined : view.events.get(eventId);
      if (event === undefined) return metric('not-found'), { ok: false, code: 'not_found' };
      if (!event.rateable) return metric('not-rated'), { ok: false, code: 'forbidden', reason: 'not-rated' };
      if (!(await hasStamp(subject, view.season, eventId))) return metric('no-stamp'), { ok: false, code: 'forbidden', reason: 'no-stamp' };
      const window = voteWindow(now, event.midnightMs, view.closeAt, SERVER_CLOCK_TOLERANCE_MS);
      if (window !== 'open') return metric(window), { ok: false, code: 'conflict', reason: window };
      const refused = admit === undefined ? undefined : await admit(view.season, eventId);
      if (refused !== undefined) return metric('rate-limited'), { ok: false, code: 'rate_limited', retryAfterMs: refused.retryAfterMs };
      await store.upsertVote(subject, view.season, eventId, stars, now);
      metric('ok');
      return { ok: true, eventId, stars };
    },

    async board() {
      const now = clock.now();
      const view = await catalog(now);
      const totals = view.season === '' ? [] : await store.totals(view.season);
      return boardOf(view, totals, now);
    },

    async mine(subject) {
      const view = await catalog(clock.now());
      return view.season === '' ? {} : store.mine(subject, view.season);
    },
  };
}

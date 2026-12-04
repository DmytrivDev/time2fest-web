import { describe, expect, it } from 'vitest';
import type { RatingService } from '@/lib/api/contracts/rating';
import type { Ms } from '@/lib/data/types';

/** One person on one device: its own session (http: cookie jar; sim: the shared fresh guest store). */
export interface RatingSubject {
  svc: RatingService;
  /** Gives this person the stamp of `eventId` by the production path; leaves the clock after `m + 15 s` (inside the voting window). */
  stamp(eventId: string): Promise<void>;
}

/** What a rating suite run needs from the world around the adapter. */
export interface RatingSuiteCtx {
  makeSubject(): RatingSubject;
  /** A rateable event (the main celebration of a city) and its midnight `m`. */
  event(): { eventId: string; momentMs: Ms };
  /** An event that is not rateable (not the main celebration, or countdown-only); `undefined` when the catalog has none. */
  unrateableEventId(): string | undefined;
  /** The clock moves to the instant the rating closes (plus a margin). */
  closeRating(): Promise<void>;
}

type Res<T> = { ok: true; value: T } | { ok: false; error: { code: string; reason?: string } };

async function unwrap<T>(p: Promise<Res<T>>): Promise<T> {
  const r = await p;
  if (!r.ok) throw new Error(`${r.error.code}/${r.error.reason ?? ''}`);
  return r.value;
}

async function refusal(p: Promise<Res<unknown>>): Promise<{ code: string; reason?: string }> {
  const r = await p;
  if (r.ok) throw new Error('expected a refusal');
  return { code: r.error.code, ...(r.error.reason !== undefined ? { reason: r.error.reason } : {}) };
}

/** One behaviour suite for the `rating` domain (SPEC-19B AC-40, AC-45), run on sim and http. */
export function describeDomain(name: string, ctx: RatingSuiteCtx): void {
  describe(name, () => {
    it('a new person: a well-formed board, places 1..n in a row, no own votes', async () => {
      const board = await unwrap(ctx.makeSubject().svc.board());
      expect(board.mine).toEqual({});
      expect(typeof board.closed).toBe('boolean');
      expect(Number.isInteger(board.totalVotes) && board.totalVotes >= 0).toBe(true);
      const places = board.rows.map((r) => r.place).sort((a, b) => a - b);
      expect(places).toEqual(places.map((_, i) => i + 1));
    });

    it('no stamp → forbidden / no-stamp; nothing is saved', async () => {
      const p = ctx.makeSubject();
      const { eventId } = ctx.event();
      expect(await refusal(p.svc.vote(eventId, 4))).toEqual({ code: 'forbidden', reason: 'no-stamp' });
      expect((await unwrap(p.svc.board())).mine).toEqual({});
    });

    it('an unknown event → not_found', async () => {
      expect((await refusal(ctx.makeSubject().svc.vote('no-such-event', 4))).code).toBe('not_found');
    });

    it('an event outside the rating → forbidden / not-rated', async (t) => {
      const id = ctx.unrateableEventId();
      if (!id) return t.skip();
      expect(await refusal(ctx.makeSubject().svc.vote(id, 4))).toEqual({ code: 'forbidden', reason: 'not-rated' });
    });

    it('a stamp inside the window: the vote is saved, appears in mine, and a repeat replaces it', async () => {
      const p = ctx.makeSubject();
      const { eventId } = ctx.event();
      await p.stamp(eventId);
      expect(await unwrap(p.svc.vote(eventId, 4))).toEqual({ eventId, stars: 4 });
      expect((await unwrap(p.svc.board())).mine).toEqual({ [eventId]: 4 });
      expect(await unwrap(p.svc.vote(eventId, 2))).toEqual({ eventId, stars: 2 });
      expect((await unwrap(p.svc.board())).mine).toEqual({ [eventId]: 2 });
    });

    it('after the close → conflict / closed; the old vote stays', async () => {
      const p = ctx.makeSubject();
      const { eventId } = ctx.event();
      await p.stamp(eventId);
      await unwrap(p.svc.vote(eventId, 5));
      await ctx.closeRating();
      expect(await refusal(p.svc.vote(eventId, 1))).toEqual({ code: 'conflict', reason: 'closed' });
      const board = await unwrap(p.svc.board());
      expect(board.mine).toEqual({ [eventId]: 5 });
      expect(board.closed).toBe(true);
    });
  });
}

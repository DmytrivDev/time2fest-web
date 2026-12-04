/**
 * Rating routes (SPEC-19 W44, AC-41 ... AC-47, NFR-5, NFR-6), `{ok:true,value}` envelope throughout:
 * - `GET /api/rating` (`rating-board`, public, `public, s-maxage=15`): `RatingBoard`, no personal data; the envelope also
 *   carries `version` (= total votes) because the edge keeps public bodies by version (`workers/edge/src/publicCache.ts`).
 * - `GET /api/me/rating-votes` (`rating-mine`, no `subject` field): the session subject's `{eventId: stars}`; without a
 *   session `{}` and no guest is created.
 * - `PUT /api/me/rating-votes/:eventId` (`rating-vote`, `subject: 'required'`, 4 KiB): `{stars}` -> `{eventId, stars}`
 *   or `forbidden/no-stamp|not-rated`, `conflict/not-open|closed`, `not_found`, `validation`.
 *   A valid vote also passes the per-client gate `rating-vote-client` (S19-21) → `rate_limited` + `retryAfterMs`.
 * The subject is only ever the session's. Sorted by key.
 */
import { createHash } from 'node:crypto';
import { ratingVoteBody } from '@time2fest/contracts/schemas';
import type { RatingVoteBodyParsed } from '@time2fest/contracts/schemas';
import { checkKeyedLimit } from '../platform/rateLimit';
import { DependencyUnavailable, type FastStore } from '../ports';
import type { RatingVoteAdmit } from '../rating/service';
import { rateLimitRegistry } from '../registries/rateLimits';
import { ratingOf } from './deps';
import { failure } from './pipeline';
import type { Ctx, RouteRow } from './types';

export const RATING_BODY_MAX_BYTES = 4_096;
export const RATING_BOARD_CACHE_CONTROL = 'public, s-maxage=15';
const EVENT_ID_MAX = 120;
export const RATING_VOTE_CLIENT_ROW = 'rating-vote-client';

const short = (v: string): string => createHash('sha256').update(v).digest('hex').slice(0, 24);

/**
 * The per-client gate of a vote (S19-21): a subject not yet admitted for this event, client and hour counts one hit of
 * `rating-vote-client` (key = client `ipDay` + event); admitted subjects re-vote freely. Keys carry hashes only.
 */
export function ratingVoteAdmit(ctx: Ctx, subject: string): RatingVoteAdmit {
  return async (season, eventId) => {
    const row = rateLimitRegistry.find((r) => r.key === RATING_VOTE_CLIENT_ROW);
    if (row === undefined) return undefined;
    const now = ctx.clock.now();
    const client = await ctx.client.ipDay();
    const key = `${client}:${short(`${season}:${eventId}`)}`;
    const marker = `rating:voter:${key}:${Math.floor(now / row.windowMs)}:${short(subject)}`;
    const onStore = async <T>(run: (s: FastStore) => Promise<T>): Promise<T> => {
      try {
        return await run(ctx.deps.redis);
      } catch (err) {
        if (!(err instanceof DependencyUnavailable)) throw err;
        return run(ctx.deps.memory);
      }
    };
    if ((await onStore((s) => s.get(marker))) !== null) return undefined;
    const verdict = await checkKeyedLimit(row, key, { fast: ctx.deps.redis, memory: ctx.deps.memory }, now);
    if (!verdict.ok) return { retryAfterMs: verdict.error.retryAfterMs ?? row.windowMs };
    await onStore((s) => s.set(marker, '1', row.windowMs));
    return undefined;
  };
}

export const ratingRoutes: readonly RouteRow[] = [
  {
    key: 'rating-board',
    method: 'GET',
    path: '/api/rating',
    public: true,
    needs: ['db'],
    rateLimit: 'site-read',
    async handler(ctx) {
      const value = await ratingOf(ctx.deps).service.board();
      return new Response(JSON.stringify({ ok: true, value, version: value.totalVotes }), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': RATING_BOARD_CACHE_CONTROL },
      });
    },
  },
  {
    key: 'rating-mine',
    method: 'GET',
    path: '/api/me/rating-votes',
    needs: ['db'],
    rateLimit: 'rating-mine',
    async handler(ctx) {
      if (ctx.subject === undefined) return { ok: true, value: {} };
      return { ok: true, value: await ratingOf(ctx.deps).service.mine(ctx.subject) };
    },
  },
  {
    key: 'rating-vote',
    method: 'PUT',
    path: '/api/me/rating-votes/:eventId',
    needs: ['db'],
    subject: 'required',
    body: ratingVoteBody,
    maxBodyBytes: RATING_BODY_MAX_BYTES,
    rateLimit: 'rating-vote',
    async handler(ctx) {
      if (ctx.subject === undefined) return failure('unauthorized');
      const eventId = ctx.params?.eventId;
      if (eventId === undefined || eventId.length === 0 || eventId.length > EVENT_ID_MAX) return failure('not_found');
      const { stars } = ctx.body as RatingVoteBodyParsed;
      const out = await ratingOf(ctx.deps).service.vote(ctx.subject, eventId, stars, ratingVoteAdmit(ctx, ctx.subject));
      if (out.ok) return { ok: true, value: { eventId: out.eventId, stars: out.stars } };
      if (out.code === 'rate_limited') return failure('rate_limited', { retryAfterMs: out.retryAfterMs });
      return out.code === 'not_found' ? failure('not_found') : failure(out.code, { reason: out.reason });
    },
  },
];

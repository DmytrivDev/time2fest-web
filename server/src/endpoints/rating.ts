/**
 * Rating routes (SPEC-19 W44, AC-41 ... AC-47, NFR-5, NFR-6), `{ok:true,value}` envelope throughout:
 * - `GET /api/rating` (`rating-board`, public, `public, s-maxage=15`): `RatingBoard`, no personal data; the envelope also
 *   carries `version` (= total votes) because the edge keeps public bodies by version (`workers/edge/src/publicCache.ts`).
 * - `GET /api/me/rating-votes` (`rating-mine`, no `subject` field): the session subject's `{eventId: stars}`; without a
 *   session `{}` and no guest is created.
 * - `PUT /api/me/rating-votes/:eventId` (`rating-vote`, `subject: 'required'`, 4 KiB): `{stars}` -> `{eventId, stars}`
 *   or `forbidden/no-stamp|not-rated`, `conflict/not-open|closed`, `not_found`, `validation`.
 * The subject is only ever the session's. Sorted by key.
 */
import { ratingVoteBody } from '@time2fest/contracts/schemas';
import type { RatingVoteBodyParsed } from '@time2fest/contracts/schemas';
import { ratingOf } from './deps';
import { failure } from './pipeline';
import type { RouteRow } from './types';

export const RATING_BODY_MAX_BYTES = 4_096;
export const RATING_BOARD_CACHE_CONTROL = 'public, s-maxage=15';
const EVENT_ID_MAX = 120;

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
    rateLimit: 'notif-list',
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
      const out = await ratingOf(ctx.deps).service.vote(ctx.subject, eventId, stars);
      if (out.ok) return { ok: true, value: { eventId: out.eventId, stars: out.stars } };
      return out.code === 'not_found' ? failure('not_found') : failure(out.code, { reason: out.reason });
    },
  },
];

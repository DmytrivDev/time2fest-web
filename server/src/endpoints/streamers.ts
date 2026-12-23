/**
 * Streamer Pass routes (SPEC-27):
 * - `GET /api/streamers` (public, in `PUBLIC_ROUTES`, cached by the edge): the directory; the envelope also carries
 *   `version` (= `at`) because the edge keeps public bodies by version, as the rating board.
 * - `GET /api/streamers/avatar/:id`: the picture, `public, max-age=3600` (`publicAsset`: a fixed address of fixed bytes,
 *   never a page: `nosniff`, `inline`, an empty CSP). A hidden one answers its owner only, `no-store`.
 * - `/api/me/streamer*`: the own card, the picture (raw image body) and the beat; a non-streamer → `forbidden/not-streamer`.
 * - `POST /api/streamers/invite/{lookup,claim}`: the code travels in the body only and is never logged; the limits are
 *   those of the gift link (`gifts.ts`): a minute row on the route and a daily row per client here.
 */
import { AVATAR_MAX_BYTES } from '@time2fest/contracts';
import { myStreamerPatchBody, streamerCodeBody } from '@time2fest/contracts/schemas';
import { z } from 'zod';
import { checkKeyedLimit } from '../platform/rateLimit';
import { rateLimitRegistry } from '../registries/rateLimits';
import { streamersOf } from './paymentsWiring';
import { failure } from './pipeline';
import type { Ctx, Outcome, RouteRow } from './types';

type CodeBody = z.infer<typeof streamerCodeBody>;
type PatchBody = z.infer<typeof myStreamerPatchBody>;

export const STREAMERS_CACHE_CONTROL = 'public, s-maxage=15';
export const AVATAR_CACHE_CONTROL = 'public, max-age=3600';
/** Above the picture limit, so a slightly bigger picture still gets `avatar-size`; far bigger ones are cut off with 413. */
const AVATAR_BODY_MAX_BYTES = AVATAR_MAX_BYTES * 2;

const accountOf = (ctx: Ctx): string | null => (ctx.subjectKind === 'account' && ctx.subject !== undefined ? ctx.subject : null);

/** The keyed per-client daily row; `null` = admitted. */
async function perClient(ctx: Ctx, key: 'streamer-claim-ip-day' | 'streamer-lookup-day'): Promise<Outcome | null> {
  const row = rateLimitRegistry.find((r) => r.key === key);
  if (row === undefined) return failure('unknown');
  const verdict = await checkKeyedLimit(row, await ctx.client.ipDay(), { fast: ctx.deps.redis, memory: ctx.deps.memory }, ctx.clock.now());
  return verdict.ok ? null : { ok: false, error: verdict.error };
}

export const streamerRoutes: readonly RouteRow[] = [
  {
    key: 'streamer-avatar-delete',
    method: 'DELETE',
    path: '/api/me/streamer/avatar',
    needs: ['db'],
    subject: 'required',
    rateLimit: 'streamer-me',
    handler: (ctx) => streamersOf(ctx.deps).removeAvatar(accountOf(ctx)),
  },
  {
    key: 'streamer-avatar-get',
    method: 'GET',
    path: '/api/streamers/avatar/:id',
    publicAsset: true,
    needs: ['db'],
    rateLimit: 'site-read',
    async handler(ctx) {
      const picture = await streamersOf(ctx.deps).avatar(ctx.params?.id ?? '', accountOf(ctx));
      if (picture === null) return failure('not_found');
      return new Response(new Uint8Array(picture.bytes), {
        status: 200,
        headers: {
          'Content-Type': picture.type,
          'Content-Length': String(picture.bytes.length),
          'Cache-Control': picture.shared ? AVATAR_CACHE_CONTROL : 'private, no-store',
          'Content-Disposition': 'inline',
          'Content-Security-Policy': "default-src 'none'",
          'X-Content-Type-Options': 'nosniff',
        },
      });
    },
  },
  {
    key: 'streamer-avatar-put',
    method: 'PUT',
    path: '/api/me/streamer/avatar',
    needs: ['db'],
    subject: 'required',
    // The exact bytes on `ctx.rawBody`; the Origin check of a mutating route stays.
    rawBody: true,
    maxBodyBytes: AVATAR_BODY_MAX_BYTES,
    rateLimit: 'streamer-avatar',
    handler: (ctx) => streamersOf(ctx.deps).putAvatar(accountOf(ctx), ctx.rawBody ?? Buffer.alloc(0)),
  },
  {
    key: 'streamer-beat',
    method: 'POST',
    path: '/api/me/streamer/beat',
    needs: ['db'],
    subject: 'required',
    maxBodyBytes: 1_024,
    rateLimit: 'streamer-beat',
    handler: (ctx) => streamersOf(ctx.deps).beat(accountOf(ctx)),
  },
  {
    key: 'streamer-directory',
    method: 'GET',
    path: '/api/streamers',
    public: true,
    needs: ['db'],
    rateLimit: 'site-read',
    async handler(ctx) {
      const value = await streamersOf(ctx.deps).directory();
      return new Response(JSON.stringify({ ok: true, value, version: value.at }), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': STREAMERS_CACHE_CONTROL },
      });
    },
  },
  {
    key: 'streamer-invite-claim',
    method: 'POST',
    path: '/api/streamers/invite/claim',
    needs: ['db', 'redis'],
    subject: 'required',
    body: streamerCodeBody,
    maxBodyBytes: 1_024,
    rateLimit: 'streamer-claim',
    async handler(ctx) {
      if (ctx.subject === undefined) return failure('unauthorized');
      const limited = await perClient(ctx, 'streamer-claim-ip-day');
      if (limited !== null) return limited;
      return streamersOf(ctx.deps).claim({ subject: ctx.subject, subjectKind: ctx.subjectKind ?? 'guest', code: (ctx.body as CodeBody).code, country: ctx.client.country });
    },
  },
  {
    key: 'streamer-invite-lookup',
    method: 'POST',
    path: '/api/streamers/invite/lookup',
    needs: ['db', 'redis'],
    body: streamerCodeBody,
    maxBodyBytes: 1_024,
    rateLimit: 'streamer-lookup',
    async handler(ctx) {
      const limited = await perClient(ctx, 'streamer-lookup-day');
      if (limited !== null) return limited;
      return streamersOf(ctx.deps).lookup((ctx.body as CodeBody).code, accountOf(ctx));
    },
  },
  {
    key: 'streamer-me-get',
    method: 'GET',
    path: '/api/me/streamer',
    needs: ['db'],
    rateLimit: 'streamer-me',
    async handler(ctx) {
      return { ok: true, value: await streamersOf(ctx.deps).me(accountOf(ctx)) };
    },
  },
  {
    key: 'streamer-me-patch',
    method: 'PATCH',
    path: '/api/me/streamer',
    needs: ['db'],
    subject: 'required',
    body: myStreamerPatchBody,
    maxBodyBytes: 4_096,
    rateLimit: 'streamer-me',
    handler: (ctx) => streamersOf(ctx.deps).patch(accountOf(ctx), ctx.body as PatchBody),
  },
];

/**
 * Gift pass routes (SPEC-26 AC-5, AC-6…AC-10, [Г9]):
 * - `GET /api/me/gifts` — the signed-in buyer's gifts (`[]` for a guest), `link` only while ready;
 * - `POST /api/gifts/lookup {token}` — the link holder's view; one `not_found` for unknown/unpaid/malformed tokens;
 *   20 a minute (route row) and 200 a day per client (`gift-lookup-day`, keyed by `ipDay`);
 * - `POST /api/gifts/claim {token}` — activation by a signed-in account with a verified email; 10 a minute per subject
 *   (route row, fail-closed) and 30 a day per client (`gift-claim-ip-day`).
 * The token travels in the body only (never a URL), and is never logged.
 */
import { giftTokenBody } from '@time2fest/contracts/schemas';
import { z } from 'zod';
import { checkKeyedLimit } from '../platform/rateLimit';
import { rateLimitRegistry } from '../registries/rateLimits';
import { giftsOf } from './paymentsWiring';
import { failure } from './pipeline';
import type { Ctx, Outcome, RouteRow } from './types';

type TokenBody = z.infer<typeof giftTokenBody>;

const lookupDay = rateLimitRegistry.find((r) => r.key === 'gift-lookup-day');
const claimDay = rateLimitRegistry.find((r) => r.key === 'gift-claim-ip-day');

/** The keyed per-client daily row; `null` = admitted. */
async function perClient(ctx: Ctx, key: 'gift-lookup-day' | 'gift-claim-ip-day'): Promise<Outcome | null> {
  const row = key === 'gift-lookup-day' ? lookupDay : claimDay;
  if (row === undefined) return failure('unknown');
  const verdict = await checkKeyedLimit(row, await ctx.client.ipDay(), { fast: ctx.deps.redis, memory: ctx.deps.memory }, ctx.clock.now());
  return verdict.ok ? null : { ok: false, error: verdict.error };
}

export const giftsListRoute: RouteRow = {
  key: 'gifts-list',
  method: 'GET',
  path: '/api/me/gifts',
  needs: ['db'],
  subject: 'required',
  rateLimit: 'orders-read',
  async handler(ctx) {
    if (ctx.subject === undefined) return failure('unauthorized');
    return giftsOf(ctx.deps).list(ctx.subjectKind === 'account' ? ctx.subject : null);
  },
};

export const giftsLookupRoute: RouteRow = {
  key: 'gifts-lookup',
  method: 'POST',
  path: '/api/gifts/lookup',
  needs: ['db', 'redis'],
  body: giftTokenBody,
  maxBodyBytes: 1_024,
  rateLimit: 'gift-lookup',
  async handler(ctx) {
    const limited = await perClient(ctx, 'gift-lookup-day');
    if (limited !== null) return limited;
    return giftsOf(ctx.deps).lookup((ctx.body as TokenBody).token);
  },
};

export const giftsClaimRoute: RouteRow = {
  key: 'gifts-claim',
  method: 'POST',
  path: '/api/gifts/claim',
  needs: ['db', 'redis'],
  subject: 'required',
  body: giftTokenBody,
  maxBodyBytes: 1_024,
  rateLimit: 'gift-claim',
  async handler(ctx) {
    if (ctx.subject === undefined) return failure('unauthorized');
    const limited = await perClient(ctx, 'gift-claim-ip-day');
    if (limited !== null) return limited;
    return giftsOf(ctx.deps).claim({ subject: ctx.subject, subjectKind: ctx.subjectKind ?? 'guest', device: ctx.device, token: (ctx.body as TokenBody).token });
  },
};

export const giftRoutes: readonly RouteRow[] = [giftsClaimRoute, giftsListRoute, giftsLookupRoute];

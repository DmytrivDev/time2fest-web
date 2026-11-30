/**
 * `POST /api/checkout` (SPEC-17 [П-10]; AC-4 … AC-13, NFR-5): the subject is the session's (a guest is created on the
 * first write); the body is the strict contract schema (no price field) plus the site `locale` ([А14], AC-63); the
 * rate rows `checkout-start` (route), `checkout-start-day` and the per-client `checkout-start-ip` / `checkout-start-ip-day`
 * (here, S17-01) run before the service. Emails never logged.
 */
import { checkoutStartBody } from '@time2fest/contracts/schemas';
import { z } from 'zod';
import { checkKeyedLimit, checkLimit } from '../platform/rateLimit';
import { rateLimitRegistry } from '../registries/rateLimits';
import { paymentsOf } from './deps';
import { failure } from './pipeline';
import type { RouteRow } from './types';

/** The contract body + `locale` (uk/en/es/fr, anything else stored as `en`). */
export const checkoutStartRouteBody = checkoutStartBody.extend({ locale: z.string().max(16).optional() }).strict();
type Body = z.infer<typeof checkoutStartRouteBody>;

const dayRow = rateLimitRegistry.find((r) => r.key === 'checkout-start-day');
const ipRows = ['checkout-start-ip', 'checkout-start-ip-day'].map((key) => rateLimitRegistry.find((r) => r.key === key));

export const checkoutStartRoute: RouteRow = {
  key: 'checkout-start',
  method: 'POST',
  path: '/api/checkout',
  needs: ['db', 'redis'],
  subject: 'required',
  body: checkoutStartRouteBody,
  maxBodyBytes: 4_096,
  rateLimit: 'checkout-start',
  async handler(ctx) {
    if (ctx.subject === undefined) return failure('unauthorized');
    const origin = ctx.req.headers.get('origin');
    if (origin === null) return failure('forbidden');
    if (dayRow === undefined) return failure('unknown');
    const stores = { fast: ctx.deps.redis, memory: ctx.deps.memory };
    const day = await checkLimit(dayRow, { subject: ctx.subject }, stores);
    if (!day.ok) return { ok: false, error: day.error };
    const ipDay = await ctx.client.ipDay();
    for (const row of ipRows) {
      if (row === undefined) return failure('unknown');
      const verdict = await checkKeyedLimit(row, ipDay, stores, ctx.clock.now());
      if (!verdict.ok) return { ok: false, error: verdict.error };
    }
    const body = ctx.body as Body;
    return paymentsOf(ctx.deps).start({
      subject: ctx.subject,
      subjectKind: ctx.subjectKind ?? 'guest',
      device: ctx.device,
      origin,
      ipDay,
      body: { email: body.email, returnPath: body.returnPath, clientId: body.clientId, priceVersion: body.priceVersion, consent: body.consent, locale: body.locale },
    });
  },
};

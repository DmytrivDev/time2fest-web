/**
 * The owner's review of found streams (SPEC-21b), Payload glue (ring 4), thin: the decisions are `live/reviewDecide.ts`,
 * the same ones a tap in Telegram takes. Behind the Access gate and the `owner` role, else 403 with nothing read.
 * - `GET /cms-api/streams/queue` → `ReviewQueueValue`: what waits for a yes, nearest midnight first, and what was decided.
 * - `POST /cms-api/streams/decide` `ReviewDecideBody` → `{ videoId, state }`; a refused tap is 409 with its `reason`
 *   (`ReviewRefusal`), 404 for `not-found`.
 * - `POST /cms-api/streams/decider` `ReviewDeciderBody`: who decides.
 */
import { ReviewDecideBodySchema, ReviewDeciderBodySchema } from '@time2fest/contracts/schemas';
import type { Endpoint, PayloadRequest } from 'payload';
import { resolveActor } from '../audit/journal';
import type { Deps } from '../endpoints/types';
import { judgeKind } from '../live/review';
import { decideByOwner, reviewQueue, type ReviewDeps } from '../live/reviewDecide';
import { setStreamsDecider } from '../live/sources';
import type { ReviewQueueValue } from '@time2fest/contracts';
import { isOwner, jsonBodyOf, NO_STORE, streamsFail } from './cmsHttp';

export type ReviewFor = (deps: Deps) => Promise<ReviewDeps & { judge: ReviewQueueValue['judge'] }>;

/** The root is loaded per call: it imports the registries, so a static import would be a cycle. */
export const reviewOf: ReviewFor = async (deps) => {
  const { reviewDepsOf, reviewJudgesOf } = await import('../container');
  return { ...reviewDepsOf(deps), judge: judgeKind(reviewJudgesOf(deps)) };
};

const ownerActor = (req: PayloadRequest) => ({ ...resolveActor(req.user, req.context), kind: 'owner' as const });
const good = (value: unknown) => Response.json({ ok: true, value }, { headers: NO_STORE });

export function reviewEndpoints(resolve: () => Promise<Deps>, reviewFor: ReviewFor = reviewOf): Endpoint[] {
  /** Owner only; any failure of a store is `unavailable`. */
  const guarded =
    (run: (req: PayloadRequest) => Promise<Response>): Endpoint['handler'] =>
    async (req) => {
      if (!isOwner(req)) return streamsFail('forbidden');
      return run(req).catch(() => streamsFail('unavailable'));
    };
  return [
    {
      path: '/streams/queue',
      method: 'get',
      handler: guarded(async () => {
        const review = await reviewFor(await resolve());
        return good(await reviewQueue(review, review.judge));
      }),
    },
    {
      path: '/streams/decide',
      method: 'post',
      handler: guarded(async (req) => {
        const body = await jsonBodyOf(req, ReviewDecideBodySchema);
        if (!body) return streamsFail('invalid');
        const result = await decideByOwner(await reviewFor(await resolve()), { ...body, actor: ownerActor(req) });
        if (result.ok) return good({ videoId: body.videoId, state: result.state });
        return streamsFail(result.refusal === 'not-found' ? 'not-found' : 'invalid-state', result.refusal);
      }),
    },
    {
      path: '/streams/decider',
      method: 'post',
      handler: guarded(async (req) => {
        const body = await jsonBodyOf(req, ReviewDeciderBodySchema);
        if (!body) return streamsFail('invalid');
        const result = await setStreamsDecider(await reviewFor(await resolve()), { ...body, actor: ownerActor(req) });
        return result.ok ? good(result.value) : streamsFail(result.code, result.detail);
      }),
    },
  ];
}

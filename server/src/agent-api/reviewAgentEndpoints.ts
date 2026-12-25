/**
 * The cloud judge's and searcher's addresses (SPEC-21b), Payload glue (ring 4): beside `streamAgentEndpoints.ts`, the
 * same role, gate and per-minute limits.
 * - `GET /cms-api/stream-agent/review-queue` → `AgentReviewQueueResponse`: claims up to 15 waiting videos for this agent.
 * - `POST /cms-api/stream-agent/verdict` `AgentVerdictBody` → `{ videoId }`. Accepted only for a video this agent holds a
 *   claim on, else 409. The agent is not told what its verdict did: the server applies the owner's setting.
 * - `GET /cms-api/stream-agent/gaps?hours=` → `AgentGapsResponse`: events ahead without a celebration on the site.
 */
import { AgentGapsQuerySchema, AgentVerdictBodySchema } from '@time2fest/contracts/schemas';
import type { Endpoint, PayloadRequest } from 'payload';
import { isStreamAgent, jsonBodyOf, NO_STORE, streamsFail } from '../admin/cmsHttp';
import { reviewOf, type ReviewFor } from '../admin/reviewEndpoints';
import type { Deps } from '../endpoints/types';
import { applyVerdict, claimQueue, streamGaps, type ReviewDeps } from '../live/reviewDecide';
import { agentId, minuteLimit, PROPOSE_ROW, READ_ROW } from './streamAgentEndpoints';

const good = (value: unknown) => Response.json({ ok: true, value }, { headers: NO_STORE });
/** The claim holder: one agent record. */
const holderOf = (req: PayloadRequest) => `agent:${agentId(req)}`;

export function reviewAgentEndpoints(resolve: () => Promise<Deps>, reviewFor: ReviewFor = reviewOf): Endpoint[] {
  const endpoint = (path: string, method: 'get' | 'post', row: string, run: (req: PayloadRequest, review: ReviewDeps) => Promise<Response>): Endpoint => ({
    path: `/stream-agent/${path}`,
    method,
    handler: async (req) => {
      if (!isStreamAgent(req)) return streamsFail('forbidden');
      try {
        const deps = await resolve();
        return (await minuteLimit(deps, row, req)) ?? (await run(req, await reviewFor(deps)));
      } catch {
        return streamsFail('unavailable');
      }
    },
  });
  return [
    endpoint('review-queue', 'get', READ_ROW, async (req, review) => good(await claimQueue(review, holderOf(req)))),
    endpoint('verdict', 'post', PROPOSE_ROW, async (req, review) => {
      const body = await jsonBodyOf(req, AgentVerdictBodySchema);
      if (!body) return streamsFail('invalid');
      const { videoId, city, ...opinion } = body;
      const outcome = await applyVerdict(review, { videoId, opinion, holder: holderOf(req), ...(city ? { city } : {}) });
      return outcome === 'not-claimed' ? streamsFail('invalid-state', 'not-claimed') : good({ videoId });
    }),
    endpoint('gaps', 'get', READ_ROW, async (req, review) => {
      const search = req.searchParams ?? new URL(req.url ?? 'http://local/').searchParams;
      const query = AgentGapsQuerySchema.safeParse(Object.fromEntries(search));
      return query.success ? good(await streamGaps(review, query.data.hours)) : streamsFail('invalid');
    }),
  ];
}

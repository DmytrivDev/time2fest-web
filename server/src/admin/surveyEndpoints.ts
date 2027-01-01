/**
 * The owner's «Опитування» page (decision 2027-01-01), ring 4: `GET /cms-api/survey` gives every answer with its account and how
 * many letters went. Access gate and the `owner` role; the addresses never leave this answer.
 */
import type { Endpoint } from 'payload';
import { rightsDbOf } from '../auth/pool';
import type { Deps } from '../endpoints/types';
import { limited } from '../stats/store';
import { readAnswers, sentCounts } from '../survey/store';
import { fail, isOwner, NO_STORE } from './cmsHttp';

export function surveyEndpoints(resolve: () => Promise<Deps>): Endpoint[] {
  return [
    {
      path: '/survey',
      method: 'get',
      handler: async (req) => {
        if (!isOwner(req)) return fail('forbidden');
        try {
          const value = await limited(await rightsDbOf(await resolve()), async (q) => ({ rows: await readAnswers(q), sent: await sentCounts(q) }));
          return Response.json({ ok: true, value }, { headers: NO_STORE });
        } catch {
          return fail('unavailable');
        }
      },
    },
  ];
}

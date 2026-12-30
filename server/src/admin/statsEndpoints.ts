/**
 * The owner's «Статистика» page (decision 2026-12-30), ring 4, every class: `GET /cms-api/stats` gives the ready snapshot (one row
 * by key, nothing is counted here), `POST /cms-api/stats/toggle` `{enabled}` turns the counting off and on. Both: Access gate and
 * the `owner` role.
 */
import type { Endpoint } from 'payload';
import { z } from 'zod';
import { rightsDbOf } from '../auth/pool';
import type { Deps } from '../endpoints/types';
import { limited, readAnswer, setEnabled } from '../stats/store';
import { fail, isOwner, jsonBodyOf, NO_STORE } from './cmsHttp';

const ToggleSchema = z.object({ enabled: z.boolean() }).strict();

export function statsEndpoints(resolve: () => Promise<Deps>): Endpoint[] {
  return [
    {
      path: '/stats',
      method: 'get',
      handler: async (req) => {
        if (!isOwner(req)) return fail('forbidden');
        try {
          const value = await limited(await rightsDbOf(await resolve()), readAnswer);
          return Response.json({ ok: true, value }, { headers: NO_STORE });
        } catch {
          return fail('unavailable');
        }
      },
    },
    {
      path: '/stats/toggle',
      method: 'post',
      handler: async (req) => {
        if (!isOwner(req)) return fail('forbidden');
        const body = await jsonBodyOf(req, ToggleSchema);
        if (body === null) return fail('validation');
        try {
          await limited(await rightsDbOf(await resolve()), (q) => setEnabled(q, body.enabled));
          return Response.json({ ok: true, value: { enabled: body.enabled } }, { headers: NO_STORE });
        } catch {
          return fail('unavailable');
        }
      },
    },
  ];
}

/**
 * "Share my schedule" by a short link (owner decision 2026-12-18; service `rights/scheduleShare.ts`). Transport only:
 * - `POST /api/schedule/share {showNick}` (`schedule-share-create`): `subject: 'required'`, 1 KiB, rate row
 *   `schedule-share` (per subject). A pass is needed (`forbidden`). → `{id, showNick}`: the active link or a new one.
 * - `DELETE /api/schedule/share` (`schedule-share-disable`): the session's subject (none → `unauthorized`, no guest is
 *   created for it), rate row `schedule-share`. → `{ok: true}` (also when there was no active link).
 * - `GET /api/schedule/share/:id` (`schedule-share-read`): no session needed, rate row `schedule-share-read` per client
 *   (ipDay). → `{nick, flagCode, schedule}`; unknown → `not_found`; turned off → `not_found/gone`.
 * None is public: the pipeline answers `Cache-Control: private, no-store` and the edge does not cache them (the
 * schedule is live). The subject is only ever the session's; no body or path carries a subject id.
 */
import { scheduleShareBody, type ScheduleShareBody } from '@time2fest/contracts/schemas';
import { SCHEDULE_SHARE_PATH } from '@time2fest/contracts';
import { rightsOf } from './deps';
import { failure } from './pipeline';
import type { RouteRow } from './types';

export const SCHEDULE_SHARE_MAX_BODY_BYTES = 1_024;

export const scheduleShareRoutes: readonly RouteRow[] = [
  {
    key: 'schedule-share-create',
    method: 'POST',
    path: SCHEDULE_SHARE_PATH,
    needs: ['db'],
    subject: 'required',
    body: scheduleShareBody,
    maxBodyBytes: SCHEDULE_SHARE_MAX_BODY_BYTES,
    rateLimit: 'schedule-share',
    async handler(ctx) {
      if (ctx.subject === undefined) return failure('unauthorized');
      return rightsOf(ctx.deps).scheduleShare.share(ctx.subject, ctx.device, (ctx.body as ScheduleShareBody).showNick);
    },
  },
  {
    key: 'schedule-share-disable',
    method: 'DELETE',
    path: SCHEDULE_SHARE_PATH,
    needs: ['db'],
    rateLimit: 'schedule-share',
    async handler(ctx) {
      if (ctx.subject === undefined) return failure('unauthorized');
      return rightsOf(ctx.deps).scheduleShare.disable(ctx.subject);
    },
  },
  {
    key: 'schedule-share-read',
    method: 'GET',
    path: `${SCHEDULE_SHARE_PATH}/:id`,
    needs: ['db'],
    rateLimit: 'schedule-share-read',
    async handler(ctx) {
      const id = ctx.params?.id;
      if (id === undefined) return failure('not_found');
      return rightsOf(ctx.deps).scheduleShare.read(id);
    },
  },
];

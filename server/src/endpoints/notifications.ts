/**
 * `/api/me/notifications*` and `/api/me/notification-settings` (SPEC-19 W8, AC-4 ... AC-7, AC-11, AC-14, A4):
 * - `GET /api/me/notifications` (no `subject` field, `notif-list`): the 60 newest items of the session's subject; without a session
 *   `{items: []}` and no guest is created.
 * - `POST /api/me/notifications/read` (`subject: 'required'`, 4 KiB, `notif-read`): `{ids}` (1..60) or `{all: true}`;
 *   foreign and unknown ids are skipped silently; answers 204.
 * - `GET /api/me/notification-settings` (no `subject` field, `notif-list`): the stored settings, the defaults without a session.
 * - `PATCH /api/me/notification-settings` (`subject: 'required'`, 4 KiB, `notif-settings`): a partial body over the
 *   switches (`pay`/`account` are refused by the strict schema), merged by `applyNotifSettingsPatch`.
 * - SPEC-21b: `?v=2` (`NOTIF_WIRE_VERSION`) on the list and settings routes asks for the stream items and switches; without
 *   it the answer is what a site built before them accepts.
 * The subject is only ever the session's. Sorted by key.
 */
import { DEFAULT_NOTIF_SETTINGS, NOTIF_LIST_MAX, NOTIF_WIRE_VERSION, notifSettingsForOldSite, notifsForOldSite, type NotifSettings } from '@time2fest/contracts';
import type { NotifSettingsPatchBody } from '@time2fest/contracts/schemas';
import { notifReadBody, notifSettingsPatchBody } from '@time2fest/contracts/schemas';
import { notificationsOf } from './deps';
import { failure } from './pipeline';
import type { Ctx, RouteRow } from './types';

export const NOTIF_BODY_MAX_BYTES = 4_096;

const isNewSite = (ctx: Ctx): boolean => ctx.url.searchParams.get('v') === NOTIF_WIRE_VERSION;
const settingsFor = (ctx: Ctx, s: NotifSettings) => (isNewSite(ctx) ? s : notifSettingsForOldSite(s));

export const notificationRoutes: readonly RouteRow[] = [
  {
    key: 'notif-list',
    method: 'GET',
    path: '/api/me/notifications',
    needs: ['db'],
    rateLimit: 'notif-list',
    async handler(ctx) {
      if (ctx.subject === undefined) return { ok: true, value: { items: [] } };
      const items = await notificationsOf(ctx.deps).service.list(ctx.subject);
      return { ok: true, value: { items: (isNewSite(ctx) ? items : notifsForOldSite(items)).slice(0, NOTIF_LIST_MAX) } };
    },
  },
  {
    key: 'notif-read',
    method: 'POST',
    path: '/api/me/notifications/read',
    needs: ['db'],
    subject: 'required',
    body: notifReadBody,
    maxBodyBytes: NOTIF_BODY_MAX_BYTES,
    rateLimit: 'notif-read',
    async handler(ctx) {
      if (ctx.subject === undefined) return failure('unauthorized');
      const body = ctx.body as { ids: string[] } | { all: true };
      await notificationsOf(ctx.deps).service.markRead(ctx.subject, 'ids' in body ? { ids: body.ids } : 'all');
      return new Response(null, { status: 204 });
    },
  },
  {
    key: 'notif-settings-get',
    method: 'GET',
    path: '/api/me/notification-settings',
    needs: ['db'],
    rateLimit: 'notif-list',
    async handler(ctx) {
      if (ctx.subject === undefined) return { ok: true, value: settingsFor(ctx, DEFAULT_NOTIF_SETTINGS) };
      return { ok: true, value: settingsFor(ctx, await notificationsOf(ctx.deps).service.getSettings(ctx.subject)) };
    },
  },
  {
    key: 'notif-settings-patch',
    method: 'PATCH',
    path: '/api/me/notification-settings',
    needs: ['db'],
    subject: 'required',
    body: notifSettingsPatchBody,
    maxBodyBytes: NOTIF_BODY_MAX_BYTES,
    rateLimit: 'notif-settings',
    async handler(ctx) {
      if (ctx.subject === undefined) return failure('unauthorized');
      return { ok: true, value: settingsFor(ctx, await notificationsOf(ctx.deps).service.patchSettings(ctx.subject, ctx.body as NotifSettingsPatchBody)) };
    },
  },
];

/**
 * Notifications test door (SPEC-19 W21, AC-3). Part of the doors module: loaded only through the dynamic doors
 * `import()`, so it exists only in the `test` class with `T2F_TEST_DOORS=1`.
 *
 * - `POST /api/_test/notif-create {kind, key, params, href?, flag?}` — one item for the CALLER's subject (`subject:
 *   'required'`: a cookie-less first call gets a guest session, like any write) through the production
 *   `service.create`: the settings gate applies to the five toggle kinds, `pay`/`account` always pass; the key is the
 *   stored key (a repeat or a key beyond the newest 60 never comes back). Answers `{created, reason?}` with 200.
 *   `createdAt` = server time, strictly increasing within the process so a burst keeps its order.
 *
 * `reset` empties `notifications` and `notif_settings` (`clearNotificationsTables`).
 */
import { NOTIF_KINDS } from '@time2fest/contracts';
import { notifParamsSchemas } from '@time2fest/contracts/schemas';
import { z } from 'zod';
import { rightsDbOf } from '../auth/pool';
import { notificationsOf } from '../endpoints/deps';
import { failure } from '../endpoints/pipeline';
import type { Deps } from '../endpoints/types';
import type { NewNotif } from '../notifications/ports';
import type { DoorRow } from './registry';

const key = z.string().min(3).max(128);
const href = z.string().min(1).max(512).optional();
const flag = z.string().min(1).max(16).optional();
const row = <K extends (typeof NOTIF_KINDS)[number]>(kind: K) =>
  z.object({ kind: z.literal(kind), key, params: notifParamsSchemas[kind], href, flag }).strict();

export const NotifCreateDoorBody = z
  .discriminatedUnion('kind', [row('live'), row('stamp'), row('reply'), row('goal'), row('streak'), row('pay'), row('account')])
  .refine((b) => b.key.startsWith(`${b.kind}:`) && (b.key.split(':')[1] ?? '') !== '', { message: 'key must be <kind>:<season>:…' });
export type NotifCreateDoorBodyT = z.infer<typeof NotifCreateDoorBody>;

let lastCreatedAt = 0;

/** Empties the notifications tables (reset door). */
export async function clearNotificationsTables(deps: Deps): Promise<void> {
  lastCreatedAt = 0;
  if (!deps.auth) return;
  await (await rightsDbOf(deps)).query('DELETE FROM notifications; DELETE FROM notif_settings;');
}

export const notifCreateDoor: DoorRow = {
  key: 'notif-create',
  method: 'POST',
  path: '/api/_test/notif-create',
  body: NotifCreateDoorBody,
  subject: 'required',
  async handler(ctx) {
    if (ctx.subject === undefined) return failure('unauthorized');
    const b = ctx.body as NotifCreateDoorBodyT;
    lastCreatedAt = Math.max(ctx.deps.clock.now(), lastCreatedAt + 1);
    const item = {
      id: b.key,
      kind: b.kind,
      season: b.key.split(':')[1] ?? '',
      params: b.params,
      href: b.href ?? '/',
      createdAt: lastCreatedAt,
      ...(b.flag !== undefined ? { flag: b.flag } : {}),
    } as NewNotif;
    const r = await notificationsOf(ctx.deps).service.create(ctx.subject, item);
    return { ok: true, value: r };
  },
};

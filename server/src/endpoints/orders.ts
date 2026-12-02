/**
 * Own orders (SPEC-17 [П-12]; AC-26, AC-28, AC-30, EC-2): `GET /api/orders/:id`, `POST /api/orders/:id/cancel`,
 * `GET /api/me/orders?open=1`. An order is visible to the subject that created it, its account (at start or after the
 * guest merge) and the device it was started on; anything else is the one byte-identical `not_found` (no email, no
 * sign of existence).
 * SPEC-19 [П-7] (AC-27, AC-28, AC-31): the status read adds `accountNotice: 'setup'` for the buyer ACCOUNT itself when the
 * order is `paid` and that account's profile has no nick — derived on each read (read-only), never stored, so it
 * disappears once a nick is saved. Open orders are never `paid`, so the list needs no notice.
 */
import type { Order } from '@time2fest/contracts';
import { openOrdersQuery } from '@time2fest/contracts/schemas';
import { rightsDbOf } from '../auth/pool';
import { hasNick } from '../notifications/payments';
import type { OrderViewer } from '../payments/store';
import { notFound } from '../payments/service';
import { paymentsOf } from './deps';
import type { Deps } from './types';
import { failure } from './pipeline';
import type { Ctx, RouteRow } from './types';

function viewerOf(ctx: Ctx): OrderViewer | undefined {
  if (ctx.subject === undefined) return undefined;
  return { subject: ctx.subject, accountId: ctx.subjectKind === 'account' ? ctx.subject : null, device: ctx.device };
}

/** `accountNotice: 'setup'` for the buyer account of a paid order whose profile has no nick (AC-27, AC-28). */
async function withAccountNotice(deps: Deps, order: Order, viewer: OrderViewer): Promise<Order> {
  if (order.status !== 'paid' || viewer.accountId === null) return order;
  const db = await rightsDbOf(deps);
  const res = await db.query<{ account_id: string | null }>(`SELECT account_id::text AS account_id FROM orders WHERE id::text = $1`, [order.id]);
  if (res.rows[0]?.account_id !== viewer.accountId) return order;
  return (await hasNick(db, viewer.accountId)) ? order : { ...order, accountNotice: 'setup' };
}

export const orderStatusRoute: RouteRow = {
  key: 'orders-status',
  method: 'GET',
  path: '/api/orders/:id',
  needs: ['db'],
  subject: 'required',
  rateLimit: 'orders-read',
  async handler(ctx) {
    const viewer = viewerOf(ctx);
    if (viewer === undefined) return failure('unauthorized');
    const id = ctx.params?.id;
    if (id === undefined) return notFound();
    const res = await paymentsOf(ctx.deps).status(id, viewer);
    return res.ok ? { ok: true, value: await withAccountNotice(ctx.deps, res.value, viewer) } : res;
  },
};

export const orderCancelRoute: RouteRow = {
  key: 'orders-cancel',
  method: 'POST',
  path: '/api/orders/:id/cancel',
  needs: ['db', 'redis'],
  subject: 'required',
  rateLimit: 'orders-cancel',
  async handler(ctx) {
    const viewer = viewerOf(ctx);
    if (viewer === undefined) return failure('unauthorized');
    const id = ctx.params?.id;
    return id === undefined ? notFound() : paymentsOf(ctx.deps).cancel(id, viewer);
  },
};

export const openOrdersRoute: RouteRow = {
  key: 'orders-open',
  method: 'GET',
  path: '/api/me/orders',
  needs: ['db'],
  subject: 'required',
  query: openOrdersQuery,
  rateLimit: 'orders-read',
  async handler(ctx) {
    const viewer = viewerOf(ctx);
    if (viewer === undefined) return failure('unauthorized');
    return paymentsOf(ctx.deps).openList(viewer);
  },
};

export const orderRoutes: readonly RouteRow[] = [orderCancelRoute, openOrdersRoute, orderStatusRoute];

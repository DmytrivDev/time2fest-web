/**
 * Own orders (SPEC-17 [П-12]; AC-26, AC-28, AC-30, EC-2): `GET /api/orders/:id`, `POST /api/orders/:id/cancel`,
 * `GET /api/me/orders?open=1`. An order is visible to the subject that created it, its account (at start or after the
 * guest merge) and the device it was started on; anything else is the one byte-identical `not_found` (no email, no
 * sign of existence).
 * SPEC-19 [П-7] (AC-27, AC-28, AC-31): the status read adds `accountNotice: 'setup'` for the buyer ACCOUNT itself when the
 * order is `paid` and that account's profile has no nick — derived by `payments.status` over the rights read port on
 * each read, never stored. Open orders are never `paid`, so the list needs no notice.
 */
import { openOrdersQuery } from '@time2fest/contracts/schemas';
import type { OrderViewer } from '../payments/store';
import { notFound } from '../payments/service';
import { paymentsOf } from './deps';
import { failure } from './pipeline';
import type { Ctx, RouteRow } from './types';

function viewerOf(ctx: Ctx): OrderViewer | undefined {
  if (ctx.subject === undefined) return undefined;
  return { subject: ctx.subject, accountId: ctx.subjectKind === 'account' ? ctx.subject : null, device: ctx.device };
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
    return paymentsOf(ctx.deps).status(id, viewer);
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

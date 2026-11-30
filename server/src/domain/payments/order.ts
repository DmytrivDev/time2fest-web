/**
 * Order state machine (SPEC-17 [П-3], [А2], [А3], [А6], [А24]; AC-7, AC-18, AC-28, EC-3, EC-4), ring 1 — pure.
 *
 * Wire states: `open → pending → paid | cancelled | expired`, `paid → refunded`; `declined` is never set. A later
 * state is never overwritten by an earlier one: `refunded` 3 > `paid` 2 > `cancelled | expired | pending | open` 1.
 * A verified `checkout.completed` turns `cancelled`/`expired` into `paid` (money taken), never `refunded`; an order
 * cancelled by data erasure (`internal = 'erased'`) is paid and auto-refunded instead of granted.
 * `applyEvent` decides the next state and the effects; the caller writes it under a row lock (conditional on the
 * previous status) and runs the effects after commit. Every transition goes through it (A17-02): the service's
 * `transition`, `flagRefund` (`flag-refund`) and the subject-data erasure (`erase`).
 */
import type { OrderStatus } from '@time2fest/contracts';

export const ORDER_INTERNALS = ['refundNeeded', 'refundRequested', 'refundDue', 'erased'] as const;
export type OrderInternal = (typeof ORDER_INTERNALS)[number];

export const REFUND_REASONS = ['mismatch', 'pass-owned', 'account-deleted', 'merchant', 'dispute'] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];

/** The part of an order row the state machine reads and writes. */
export interface OrderState {
  status: OrderStatus;
  internal: OrderInternal | null;
  refundReason: RefundReason | null;
}

/** What happened to an order. `checkout.completed` carries the facts the processor found (match, holder checks). */
export type OrderEvent =
  | { type: 'session-created' }
  | { type: 'cancel' }
  | { type: 'expire' }
  | { type: 'checkout.completed'; mismatch?: boolean; passOwned?: boolean; accountDeleted?: boolean }
  | { type: 'refund.created' }
  | { type: 'dispute.created' }
  /** A paid, granted-or-not order must be refunded after commit (a grant refused as `pass-owned`, a merchant refund). */
  | { type: 'flag-refund'; reason: RefundReason }
  /** Data erasure of the subject ([А24], AC-46): unpaid orders are cancelled and marked; paid/refunded keep their state. */
  | { type: 'erase' };

export type OrderEffect =
  | { kind: 'grant' }
  | { kind: 'revoke' }
  | { kind: 'autoRefund'; reason: RefundReason }
  | { kind: 'alarm'; code: 'payments/mismatch' | 'payments/dispute' }
  | { kind: 'publish' };

export type ApplyResult =
  | { ok: true; next: OrderState; changed: boolean; effects: OrderEffect[] }
  | { ok: false; refuse: 'already-paid' };

/** `refunded` 3 > `paid` 2 > every other state 1 ([А6]). */
export function rank(status: OrderStatus): number {
  if (status === 'refunded') return 3;
  if (status === 'paid') return 2;
  return 1;
}

/** The status shown on the wire: an auto-refund in progress is still `paid` (money not returned yet, [А2]). */
export function wireStatus(order: Pick<OrderState, 'status' | 'internal'>): OrderStatus {
  if (order.internal === 'refundNeeded' || order.internal === 'refundRequested' || order.internal === 'refundDue') return 'paid';
  return order.status;
}

const same = (order: OrderState): ApplyResult => ({ ok: true, next: order, changed: false, effects: [] });
const to = (next: OrderState, effects: OrderEffect[]): ApplyResult => ({ ok: true, next, changed: true, effects: [...effects, { kind: 'publish' }] });

function completed(order: OrderState, e: Extract<OrderEvent, { type: 'checkout.completed' }>): ApplyResult {
  if (rank(order.status) >= 2) return same(order);
  const refund = (reason: RefundReason, extra: OrderEffect[] = []): ApplyResult =>
    to({ status: 'paid', internal: 'refundNeeded', refundReason: reason }, [...extra, { kind: 'autoRefund', reason }]);
  // [А24]: erased beats [А6] — never grant to an erased subject.
  if (order.internal === 'erased') return refund('account-deleted');
  if (e.mismatch === true) return refund('mismatch', [{ kind: 'alarm', code: 'payments/mismatch' }]);
  if (e.accountDeleted === true) return refund('account-deleted');
  if (e.passOwned === true) return refund('pass-owned');
  return to({ status: 'paid', internal: null, refundReason: null }, [{ kind: 'grant' }]);
}

/** The next state and effects of `event` on `order`. Repeats are no-ops (`changed: false`). */
export function applyEvent(order: OrderState, event: OrderEvent): ApplyResult {
  switch (event.type) {
    case 'session-created':
      return order.status === 'open' ? to({ ...order, status: 'pending' }, []) : same(order);
    case 'cancel':
      if (rank(order.status) >= 2) return { ok: false, refuse: 'already-paid' };
      return order.status === 'open' || order.status === 'pending' ? to({ ...order, status: 'cancelled' }, []) : same(order);
    case 'expire':
      return order.status === 'open' || order.status === 'pending' ? to({ ...order, status: 'expired' }, []) : same(order);
    case 'checkout.completed':
      return completed(order, event);
    case 'refund.created': {
      if (order.status === 'refunded') return same(order);
      const reason = order.refundReason ?? (order.internal === 'erased' ? 'account-deleted' : 'merchant');
      const internal = order.internal === 'erased' ? 'erased' : null;
      // EC-4: a refund before `checkout.completed` — refunded, nothing was granted, nothing to revoke.
      return to({ status: 'refunded', internal, refundReason: reason }, order.status === 'paid' ? [{ kind: 'revoke' }] : []);
    }
    case 'flag-refund':
      // Only a `paid` order without an internal mark; the caller requests the refund itself (no `autoRefund` effect).
      return order.status === 'paid' && order.internal === null ? to({ status: 'paid', internal: 'refundNeeded', refundReason: event.reason }, []) : same(order);
    case 'erase': {
      if (rank(order.status) >= 2) return same(order);
      const status = order.status === 'open' || order.status === 'pending' ? 'cancelled' : order.status;
      if (status === order.status && order.internal === 'erased') return same(order);
      // No publish: the subject's account and channel are gone.
      return { ok: true, next: { ...order, status, internal: 'erased' }, changed: true, effects: [] };
    }
    case 'dispute.created': {
      const alarm: OrderEffect = { kind: 'alarm', code: 'payments/dispute' };
      if (order.status === 'refunded') {
        // [А26]: status stays, the reason is set only when absent, the alarm is raised anyway.
        if (order.refundReason !== null) return { ok: true, next: order, changed: false, effects: [alarm] };
        return { ok: true, next: { ...order, refundReason: 'dispute' }, changed: true, effects: [alarm] };
      }
      const internal = order.internal === 'erased' ? 'erased' : null;
      return to({ status: 'refunded', internal, refundReason: 'dispute' }, [...(order.status === 'paid' ? [{ kind: 'revoke' } as const] : []), alarm]);
    }
  }
}

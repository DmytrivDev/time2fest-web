/**
 * The internal event `payments.order-changed` (SPEC-19 [П-6], [А5], [А6]; AC-15), ring 3. Published AFTER the order
 * transaction committed (the outbox write runs on its own connection, `tx = {}`, like `presence/events.ts`), only when
 * the transition really changed the row, for three changes:
 * - `paid` — the pass of a paid order was granted;
 * - `refund-started` — the server started an auto-refund (first entry into `refundRequested|refundDue`), with the reason;
 * - `refunded` — the order became `refunded` (refund or dispute), with the stored reason.
 * Payments never import notifications: the notifications subscriber reads this topic. A failed publish is logged
 * (order id only) and never fails the payment path. The season is the pass season of the payment instant.
 */
import type { PayChange } from '@time2fest/contracts';
import type { RefundReason } from '../domain/payments/order';
import { passSeason, type SeasonCtx } from '../domain/rights/passSeason';
import type { OrderRow } from './store';

export const ORDER_CHANGED_TOPIC = 'payments.order-changed';

/** Payload of `payments.order-changed` (spec "Module interactions"). */
export interface OrderChangedPayload {
  /** The session subject that started the order (guest or account id). */
  subject: string;
  /** The buyer account (at start or after the guest merge), else `null`. */
  accountId: string | null;
  orderId: string;
  season: string;
  change: PayChange;
  reason?: RefundReason;
}

export interface OrderEventsPort {
  /** The internal event publisher (absent without the event log). */
  internal(): { publish(tx: Record<string, never>, topic: string, payload: unknown): Promise<unknown> } | undefined;
  /** The pass season context (`T2F_SEASON_END`). */
  season(): SeasonCtx;
}

type WarnLog = { warn(fields: Record<string, unknown>): void };

/** The payload of a committed order change. */
export function orderChangedPayload(row: OrderRow, change: PayChange, season: SeasonCtx): OrderChangedPayload {
  return {
    subject: row.subject,
    accountId: row.accountId,
    orderId: row.id,
    season: passSeason(row.paidAt ?? row.createdAt, season),
    change,
    ...(change !== 'paid' && row.refundReason !== null ? { reason: row.refundReason } : {}),
  };
}

/** Writes `payments.order-changed` for a committed change. Never throws. */
export async function publishOrderChanged(events: OrderEventsPort | undefined, log: WarnLog, row: OrderRow, change: PayChange): Promise<void> {
  if (events === undefined) return;
  let result = 'ok';
  try {
    const internal = events.internal();
    if (internal === undefined) result = 'not-configured';
    else await internal.publish({}, ORDER_CHANGED_TOPIC, orderChangedPayload(row, change, events.season()));
  } catch {
    result = 'unavailable';
  }
  if (result !== 'ok') {
    try {
      log.warn({ event: 'order-changed-publish', result, orderId: row.id, change });
    } catch {
      // A logger never throws.
    }
  }
}

const CHANGES: ReadonlySet<string> = new Set(['paid', 'refund-started', 'refunded']);
const REASONS: ReadonlySet<string> = new Set(['pass-owned', 'mismatch', 'account-deleted', 'merchant', 'dispute']);

/** Guard for a received payload (the outbox stores JSON). */
export function isOrderChangedPayload(v: unknown): v is OrderChangedPayload {
  if (typeof v !== 'object' || v === null) return false;
  const p = v as Record<string, unknown>;
  return (
    typeof p.subject === 'string' &&
    p.subject !== '' &&
    (p.accountId === null || typeof p.accountId === 'string') &&
    typeof p.orderId === 'string' &&
    p.orderId !== '' &&
    typeof p.season === 'string' &&
    p.season !== '' &&
    typeof p.change === 'string' &&
    CHANGES.has(p.change) &&
    (p.reason === undefined || (typeof p.reason === 'string' && REASONS.has(p.reason)))
  );
}

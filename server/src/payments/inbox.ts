/**
 * The Creem webhook inbox (SPEC-17 [П-2], [П-4], [А7]; AC-16, AC-19, AC-24, AC-25, AC-49), ring 3 — raw SQL over the
 * rights pool (`payment_events`).
 * - `projectEvent` keeps a WHITELISTED copy of what processing needs, never the raw body (AC-49).
 * - `receive` stores a verified event in one transaction: a known event id → `duplicate` (nothing written); a known
 *   business key (checkout id of `checkout.completed`, transaction id of `refund.created` / `dispute.created`) with a
 *   new event id (a manual resend) → a row in state `duplicate`; else a `received` row.
 * - `claim` takes one attempt of a `received` row (attempts + 1); `settle` moves it to its final state.
 */
import { z } from 'zod';
import type { RightsQuery } from '../rights/ports';

export const INBOX_STATES = ['received', 'processed', 'ignored', 'unmatched', 'duplicate'] as const;
export type InboxState = (typeof INBOX_STATES)[number];

/** The whitelisted fields of a Creem event (AC-49). Absent fields are omitted. */
export interface EventProjection {
  eventId: string;
  eventType: string;
  /** The event instant in epoch ms (the payment instant for `checkout.completed`, [А5]). */
  createdAt: number;
  checkoutId?: string;
  requestId?: string;
  metadataOrderId?: string;
  productId?: string;
  amount?: number;
  amountPaid?: number;
  currency?: string;
  transactionId?: string;
  transactionStatus?: string;
  providerOrderId?: string;
  refundId?: string;
  refundStatus?: string;
  disputeId?: string;
  customerId?: string;
  customerEmail?: string;
}

/** The outer shape every Creem event has; the object itself is read field by field. */
export const creemEnvelope = z.object({
  id: z.string().min(1).max(128),
  eventType: z.string().min(1).max(64),
  created_at: z.union([z.number(), z.string()]),
  object: z.record(z.string(), z.unknown()),
});
export type CreemEnvelope = z.infer<typeof creemEnvelope>;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | undefined => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' && v.length <= 320 ? v : undefined);
const int = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) ? v : undefined);
/** An entity given inline (`{id}`) or as its id. */
const idOf = (v: unknown): string | undefined => str(v) ?? str(obj(v)?.id);

function instant(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v < 1e12 ? Math.round(v * 1000) : Math.round(v);
  if (typeof v === 'string') {
    const t = Date.parse(v);
    return Number.isNaN(t) ? undefined : t;
  }
  return undefined;
}

function put<K extends keyof EventProjection>(p: EventProjection, k: K, v: EventProjection[K] | undefined): void {
  if (v !== undefined) p[k] = v;
}

/** The projection of a verified envelope; `now` stands in for a missing or unreadable `created_at`. */
export function projectEvent(e: CreemEnvelope, now: number): EventProjection {
  const o = e.object;
  const p: EventProjection = { eventId: e.id, eventType: e.eventType, createdAt: instant(e.created_at) ?? now };
  if (e.eventType === 'checkout.completed') {
    const order = obj(o.order);
    const customer = obj(o.customer);
    put(p, 'checkoutId', str(o.id));
    put(p, 'requestId', str(o.request_id));
    put(p, 'metadataOrderId', str(obj(o.metadata)?.orderId));
    put(p, 'productId', idOf(o.product) ?? str(order?.product));
    put(p, 'amount', int(order?.amount));
    put(p, 'amountPaid', int(order?.amount_paid));
    put(p, 'currency', str(order?.currency));
    put(p, 'transactionId', idOf(order?.transaction));
    put(p, 'providerOrderId', str(order?.id));
    put(p, 'customerId', idOf(o.customer) ?? str(order?.customer));
    put(p, 'customerEmail', str(customer?.email));
    return p;
  }
  // refund.created, dispute.created and the rest: the transaction and the checkout they refer to.
  const tx = obj(o.transaction);
  const checkout = obj(o.checkout);
  const order = obj(o.order);
  if (e.eventType === 'refund.created') {
    put(p, 'refundId', str(o.id));
    put(p, 'refundStatus', str(o.status));
    put(p, 'amount', int(o.refund_amount));
    put(p, 'currency', str(o.refund_currency));
  } else if (e.eventType === 'dispute.created') {
    put(p, 'disputeId', str(o.id));
    put(p, 'amount', int(o.amount));
    put(p, 'currency', str(o.currency));
  }
  put(p, 'transactionId', idOf(o.transaction));
  put(p, 'transactionStatus', str(tx?.status));
  put(p, 'checkoutId', idOf(o.checkout));
  put(p, 'requestId', str(checkout?.request_id));
  put(p, 'metadataOrderId', str(obj(checkout?.metadata)?.orderId) ?? str(obj(o.metadata)?.orderId));
  put(p, 'providerOrderId', idOf(o.order) ?? str(tx?.order));
  put(p, 'productId', idOf(checkout?.product) ?? str(order?.product));
  put(p, 'customerId', idOf(o.customer));
  put(p, 'customerEmail', str(obj(o.customer)?.email));
  return p;
}

/** [А7]: the business key of an event type, or `null` when it has none. */
export function businessKeyOf(p: EventProjection): string | null {
  if (p.eventType === 'checkout.completed') return p.checkoutId ?? null;
  if (p.eventType === 'refund.created' || p.eventType === 'dispute.created') return p.transactionId ?? null;
  return null;
}

export interface InboxRow {
  id: string;
  providerEventId: string;
  eventType: string;
  businessKey: string | null;
  orderId: string | null;
  state: InboxState;
  projection: EventProjection;
  receivedAt: number;
  processedAt: number | null;
  attempts: number;
}

const SELECT = `id::text AS id, provider_event_id AS "providerEventId", event_type AS "eventType", business_key AS "businessKey",
  order_id::text AS "orderId", state, projection, received_at AS "receivedAt", processed_at AS "processedAt", attempts`;

function rowOf(r: Record<string, unknown>): InboxRow {
  return {
    ...(r as unknown as InboxRow),
    receivedAt: Number(r.receivedAt),
    processedAt: r.processedAt === null || r.processedAt === undefined ? null : Number(r.processedAt),
    attempts: Number(r.attempts),
  };
}

/** Attempts after which a `received` row is stuck (`payments/inbox-stuck`) and no longer retried by the runner. */
export const INBOX_MAX_ATTEMPTS = 10;

export type ReceiveResult = { kind: 'received'; row: InboxRow } | { kind: 'duplicate'; by: 'event-id' | 'business-key' };

export interface InboxStore {
  /** Call inside a transaction (two statements on the business-key path). */
  receive(q: RightsQuery, input: { id: string; projection: EventProjection; now: number }): Promise<ReceiveResult>;
  byId(q: RightsQuery, id: string): Promise<InboxRow | null>;
  /** One attempt of a `received` row: attempts + 1; `null` when the row is not `received` any more. */
  claim(q: RightsQuery, id: string): Promise<InboxRow | null>;
  /** Final state of a `received` row (no-op when it already left `received`). */
  settle(q: RightsQuery, id: string, state: Exclude<InboxState, 'received' | 'duplicate'>, now: number, orderId?: string | null): Promise<boolean>;
  /** `received` rows not newer than `before` with fewer than `maxAttempts` attempts, oldest first. */
  due(q: RightsQuery, before: number, limit: number, opts: { maxAttempts: number; exceptTypes?: readonly string[] }): Promise<InboxRow[]>;
}

export const inboxStore: InboxStore = {
  async receive(q, { id, projection, now }) {
    const key = businessKeyOf(projection);
    const ins = await q.query(
      `INSERT INTO payment_events (id, provider_event_id, event_type, business_key, state, projection, received_at)
       VALUES ($1::uuid, $2, $3, $4, 'received', $5::jsonb, $6)
       ON CONFLICT DO NOTHING RETURNING ${SELECT}`,
      [id, projection.eventId, projection.eventType, key, JSON.stringify(projection), now],
    );
    const raw = ins.rows[0];
    if (raw !== undefined) return { kind: 'received', row: rowOf(raw) };
    const known = await q.query(`SELECT 1 FROM payment_events WHERE provider_event_id = $1`, [projection.eventId]);
    if (known.rowCount > 0) return { kind: 'duplicate', by: 'event-id' };
    // A manual resend of a STUCK row (S17-04, DR-10 recovery): the row with the same business key that is still
    // `received` with its attempts used up gets a fresh set of attempts and is handed back for processing; the resend
    // itself is kept below as `duplicate`.
    const revived =
      key === null
        ? undefined
        : (
            await q.query(
              `UPDATE payment_events SET attempts = 0
                WHERE event_type = $1 AND business_key = $2 AND state = 'received' AND attempts >= $3
                RETURNING ${SELECT}`,
              [projection.eventType, key, INBOX_MAX_ATTEMPTS],
            )
          ).rows[0];
    // A manual resend: a new event id with a known business key (EC-5) — kept as `duplicate`, never processed.
    await q.query(
      `INSERT INTO payment_events (id, provider_event_id, event_type, business_key, state, projection, received_at, processed_at)
       VALUES ($1::uuid, $2, $3, $4, 'duplicate', $5::jsonb, $6, $6)
       ON CONFLICT (provider_event_id) DO NOTHING`,
      [id, projection.eventId, projection.eventType, key, JSON.stringify(projection), now],
    );
    if (revived !== undefined) return { kind: 'received', row: rowOf(revived) };
    return { kind: 'duplicate', by: 'business-key' };
  },
  async byId(q, id) {
    const res = await q.query(`SELECT ${SELECT} FROM payment_events WHERE id = $1::uuid`, [id]);
    const raw = res.rows[0];
    return raw === undefined ? null : rowOf(raw);
  },
  async claim(q, id) {
    const res = await q.query(`UPDATE payment_events SET attempts = attempts + 1 WHERE id = $1::uuid AND state = 'received' RETURNING ${SELECT}`, [id]);
    const raw = res.rows[0];
    return raw === undefined ? null : rowOf(raw);
  },
  async settle(q, id, state, now, orderId) {
    const res = await q.query(
      `UPDATE payment_events SET state = $2, processed_at = $3, order_id = COALESCE($4::uuid, order_id) WHERE id = $1::uuid AND state = 'received'`,
      [id, state, now, orderId ?? null],
    );
    return res.rowCount > 0;
  },
  async due(q, before, limit, opts) {
    const res = await q.query(
      `SELECT ${SELECT} FROM payment_events
        WHERE state = 'received' AND received_at <= $1 AND attempts < $3 AND NOT (event_type = ANY($4::text[]))
        ORDER BY received_at LIMIT $2`,
      [before, limit, opts.maxAttempts, [...(opts.exceptTypes ?? [])]],
    );
    return res.rows.map(rowOf);
  },
};

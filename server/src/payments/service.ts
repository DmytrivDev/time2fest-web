/**
 * Payments use cases of P4 (SPEC-17 [П-10], [П-12]; AC-4 … AC-13, AC-26, AC-28, AC-30, EC-2, EC-8, EC-11), ring 3.
 *
 * `start` — order of checks: consent → idempotency by `(subject, clientId)` (a `pending` order is returned with its
 * session URL; an `open` one retries the session, AC-13) → sale limit (AC-11) → switches and the selected pass
 * product (AC-10) → `priceVersion` (AC-5) → card-testing guard (AC-38) → email → `pass-owned` (AC-9) → insert `open` → `POST /v1/checkouts`
 * (never a custom price) → `pending`. The rate rows run in the route before. "Now" is the server clock (NFR-6).
 * `status` / `cancel` / `openList` — only the order's subject, its account, its device; anything else is the one
 * `notFound()` body (AC-26). Emails are never logged.
 */
import type { CheckoutSession, Order } from '@time2fest/contracts';
import type { ApiFailure, ApiSuccess } from '../endpoints/types';
import { consentRecord, orderLocale } from '../domain/payments/consent';
import { applyEvent, wireStatus, type OrderEffect, type OrderEvent, type RefundReason } from '../domain/payments/order';
import { safeReturnPath } from '../domain/payments/returnPath';
import type { SiteRecord } from '../domain/site/snapshot';
import type { PassView } from '../domain/rights/passView';
import type { RightsDb, RightsQuery } from '../rights/ports';
import type { CardTesting } from './cardTesting';
import type { CreemPort } from './ports';
import { canSee, ordersStore, type OrderRow, type OrderViewer, type OrdersStore } from './store';

export interface PaymentsServiceDeps {
  db(): Promise<RightsDb>;
  now(): number;
  /** The Creem client of the active mode; `undefined` without its key (→ `payments-off`). */
  creem(): CreemPort | undefined;
  site(): Promise<Pick<SiteRecord, 'switches' | 'productSelections'>>;
  /** `T2F_PASS_SALE_END` in epoch ms. */
  saleEnd(): number;
  passes: {
    passOwnedByEmail(email: string): Promise<boolean>;
    view(input: { accountId: string | null; device: string }): Promise<Pick<PassView, 'hasPass'>>;
  };
  /**
   * Card-testing guard (W26, [П-9]): a new start of a new subject counts the signal and, while tight, claims
   * `checkout-start-tight`. Absent → no guard. The Creem failure signal is not here: the client's `onOutcome` feeds it.
   */
  cardTesting?: Pick<CardTesting, 'admit'>;
  publish(accountId: string | null, order: Order): Promise<void>;
  newId(): string;
  store?: OrdersStore;
  log: { warn(fields: Record<string, unknown>): void };
}

export interface StartInput {
  subject: string;
  subjectKind: 'guest' | 'account';
  device: string;
  /** The request's (already allowed) origin: the `success_url` host — never a client-supplied value elsewhere. */
  origin: string;
  /** The client's daily fingerprint (the card-testing tightening counts it too). */
  ipDay?: string | undefined;
  body: {
    email?: string | undefined;
    returnPath: string;
    clientId: string;
    priceVersion: number;
    consent: unknown;
    locale?: string | undefined;
  };
}

type Result<T> = ApiSuccess<T> | ApiFailure;

const fail = (code: ApiFailure['error']['code'], reason?: string): ApiFailure => ({ ok: false, error: reason === undefined ? { code } : { code, reason } });
const PAYMENTS_OFF = fail('unavailable', 'payments-off');

/** The one `not_found` of the orders routes: same body for a foreign, unknown or malformed id (AC-26). */
export const notFound = (): ApiFailure => ({ ok: false, error: { code: 'not_found' } });

/** The wire view of an order row ([А2]: an auto-refund in progress is `paid`). */
export function toWire(row: OrderRow): Order {
  return {
    id: row.id,
    clientId: row.clientId,
    product: { kind: 'pass' },
    status: wireStatus(row),
    price: { amount: row.priceCents, currency: row.currency },
    priceVersion: row.priceVersion,
    ...(row.pendingSince !== null ? { pendingSince: row.pendingSince } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(row.email !== null ? { email: row.email } : {}),
  };
}

/** `<origin><safe path>?order=<id>` (AC-8, [А4]). */
export function successUrl(origin: string, returnPath: string, orderId: string): string {
  const url = new URL(safeReturnPath(returnPath), origin);
  url.searchParams.set('order', orderId);
  return url.toString();
}

export interface PaymentsService {
  start(input: StartInput): Promise<Result<CheckoutSession>>;
  status(id: string, viewer: OrderViewer): Promise<Result<Order>>;
  cancel(id: string, viewer: OrderViewer): Promise<Result<Order>>;
  openList(viewer: OrderViewer): Promise<Result<Order[]>>;
  /** Applies a state event under the row lock; publishes after commit. Used by the processor and the jobs later. */
  transition(id: string, event: OrderEvent, patch?: (row: OrderRow) => Partial<OrderRow>): Promise<TransitionResult>;
  /**
   * A `paid` order without an internal mark becomes `refundNeeded` with `reason` (a grant refused as `pass-owned` after
   * commit, AC-21); `false` when the order is not in that state. The wire status stays `paid` ([А2]).
   */
  flagRefund(id: string, reason: RefundReason): Promise<boolean>;
}

/** `null` = no such order, or its status moved under the conditional write. `effects` run after commit (W16). */
export type TransitionResult = { row: OrderRow; changed: boolean; effects: OrderEffect[] } | { refuse: 'already-paid' } | null;

export function createPaymentsService(deps: PaymentsServiceDeps): PaymentsService {
  const store = deps.store ?? ordersStore;

  async function transition(id: string, event: OrderEvent, patch?: (row: OrderRow) => Partial<OrderRow>): Promise<TransitionResult> {
    const db = await deps.db();
    const out = await db.tx(async (q: RightsQuery): Promise<TransitionResult> => {
      const row = await store.lockForUpdate(q, id);
      if (row === null) return null;
      const r = applyEvent(row, event);
      if (!r.ok) return { refuse: r.refuse };
      if (!r.changed) return { row, changed: false, effects: r.effects };
      const next = await store.update(q, id, row.status, {
        status: r.next.status,
        internal: r.next.internal,
        refundReason: r.next.refundReason,
        ...(patch ? patch(row) : {}),
        updatedAt: Math.max(deps.now(), row.updatedAt),
      });
      return next === null ? null : { row: next, changed: true, effects: r.effects };
    });
    if (out !== null && 'row' in out && out.changed) await deps.publish(out.row.accountId, toWire(out.row));
    return out;
  }

  async function flagRefund(id: string, reason: RefundReason): Promise<boolean> {
    const db = await deps.db();
    const row = await db.tx(async (q: RightsQuery) => {
      const cur = await store.lockForUpdate(q, id);
      if (cur === null || cur.status !== 'paid' || cur.internal !== null) return null;
      return store.update(q, id, 'paid', { internal: 'refundNeeded', refundReason: reason, updatedAt: Math.max(deps.now(), cur.updatedAt) });
    });
    if (row === null) return false;
    await deps.publish(row.accountId, toWire(row));
    return true;
  }

  /** `POST /v1/checkouts` for an `open` order, then `pending` (AC-7, AC-13). */
  async function createSession(row: OrderRow, origin: string, creem: CreemPort): Promise<Result<CheckoutSession>> {
    const outcome = await creem.createCheckout({
      productId: row.creemProductId,
      requestId: row.id,
      ...(row.email !== null ? { email: row.email } : {}),
      successUrl: successUrl(origin, row.returnPath, row.id),
      metadata: { orderId: row.id },
    });
    const now = deps.now();
    if (!outcome.ok || outcome.data.checkoutUrl === undefined) {
      deps.log.warn({ event: 'checkout-session', result: outcome.ok ? 'no-url' : outcome.kind, ...(outcome.ok ? {} : { status: outcome.status }) });
      return fail('unavailable');
    }
    const checkout = outcome.data;
    const moved = await transition(row.id, { type: 'session-created' }, () => ({ creemCheckoutId: checkout.id, pendingSince: now }));
    if (moved === null || !('row' in moved)) return fail('unavailable');
    return { ok: true, value: { order: toWire(moved.row), checkoutUrl: checkout.checkoutUrl as string } };
  }

  /** The session URL of a `pending` order (not stored: read back from Creem). */
  async function resume(row: OrderRow, creem: CreemPort): Promise<Result<CheckoutSession>> {
    if (row.creemCheckoutId === null) return fail('unavailable');
    const got = await creem.getCheckout(row.creemCheckoutId);
    if (!got.ok || got.data.checkoutUrl === undefined) return fail('unavailable');
    return { ok: true, value: { order: toWire(row), checkoutUrl: got.data.checkoutUrl } };
  }

  async function existing(row: OrderRow, origin: string): Promise<Result<CheckoutSession>> {
    if (wireStatus(row) === 'paid' || row.status === 'refunded') return fail('conflict', 'pass-owned');
    if (row.status !== 'open' && row.status !== 'pending') return fail('conflict');
    const creem = deps.creem();
    if (creem === undefined) return PAYMENTS_OFF;
    return row.status === 'pending' ? resume(row, creem) : createSession(row, origin, creem);
  }

  async function accountEmail(db: RightsQuery, accountId: string): Promise<string | null> {
    const res = await db.query<{ email: string | null }>(`SELECT email FROM users WHERE id::text = $1`, [accountId]);
    return res.rows[0]?.email ?? null;
  }

  return {
    transition,
    flagRefund,

    async start({ subject, subjectKind, device, origin, ipDay, body }) {
      const now = deps.now();
      const consent = consentRecord(body.consent, now);
      if (consent === null) return fail('validation', 'invalid-input');
      const db = await deps.db();

      const prior = await store.byClient(db, subject, body.clientId);
      if (prior !== null) return existing(prior, origin);

      if (now >= deps.saleEnd()) return PAYMENTS_OFF;
      const record = await deps.site();
      const selection = record.productSelections.pass;
      const creem = deps.creem();
      if (!record.switches.payments || !record.switches.pass || selection === undefined || creem === undefined) return PAYMENTS_OFF;
      if (body.priceVersion !== selection.priceVersion) return fail('conflict', 'price-changed');

      const accountId = subjectKind === 'account' ? subject : null;
      if (deps.cardTesting !== undefined) {
        const admitted = await deps.cardTesting.admit({ subject, accountId, device, ipDay }, now);
        if (!admitted.ok) return admitted;
      }
      const formEmail = body.email?.trim().toLowerCase();
      const email = formEmail !== undefined && formEmail !== '' ? formEmail : accountId !== null ? (await accountEmail(db, accountId))?.toLowerCase() : undefined;
      if (email === undefined) return fail('validation', 'invalid-input');

      if ((await deps.passes.passOwnedByEmail(email)) || (await deps.passes.view({ accountId, device })).hasPass) return fail('conflict', 'pass-owned');

      const inserted = await store.insert(db, {
        id: deps.newId(),
        clientId: body.clientId,
        subject,
        accountId,
        deviceId: device,
        email,
        creemProductId: selection.productId,
        priceCents: selection.price.amount,
        priceVersion: selection.priceVersion,
        consentAge18At: consent.age18At,
        consentSupplyAt: consent.supplyAt,
        consentTextVersion: consent.textVersion,
        locale: orderLocale(body.locale),
        returnPath: safeReturnPath(body.returnPath),
        createdAt: now,
      });
      if (inserted === null) {
        // A concurrent start with the same clientId won the insert: answer like a repeat (AC-4).
        const winner = await store.byClient(db, subject, body.clientId);
        return winner === null ? fail('unavailable') : existing(winner, origin);
      }
      return createSession(inserted, origin, creem);
    },

    async status(id, viewer) {
      const row = await store.byId(await deps.db(), id);
      if (row === null || !canSee(row, viewer)) return notFound();
      return { ok: true, value: toWire(row) };
    },

    async cancel(id, viewer) {
      const row = await store.byId(await deps.db(), id);
      if (row === null || !canSee(row, viewer)) return notFound();
      const out = await transition(id, { type: 'cancel' }, () => ({}));
      if (out === null) return notFound();
      if ('refuse' in out) return fail('conflict', out.refuse);
      return { ok: true, value: toWire(out.row) };
    },

    async openList(viewer) {
      const rows = await store.openFor(await deps.db(), viewer);
      return { ok: true, value: rows.map(toWire) };
    },
  };
}

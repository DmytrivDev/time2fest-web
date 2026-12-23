/**
 * Payments use cases of P4 (SPEC-17 [П-10], [П-12]; AC-4 … AC-13, AC-26, AC-28, AC-30, EC-2, EC-8, EC-11), ring 3.
 *
 * `start` — order of checks: a signed-in account with a verified email (SPEC-19 AC-22: anything else is
 * `unauthorized`/`sign-in-required`, before any claim, insert or Creem call) → consent → idempotency by `(subject, clientId)` (a `pending` order is returned with its
 * session URL; an `open` one retries the session, AC-13) → sale limit (AC-11) → switches and the selected pass
 * product (AC-10) → `priceVersion` (AC-5) → card-testing guard (AC-38) → `pass-owned` (AC-9) → insert `open` → `POST /v1/checkouts`
 * (never a custom price) → `pending`. The order email is the account's own (lower-cased); the body has no email
 * (SPEC-19 AC-23). `pass-owned` is answered only from what the caller already holds (S17-02): the device's or the
 * account's pass, or a pass on the account's own email; a paid duplicate is refunded by the processor (AC-21). The
 * route asks `signInGate` before its rate rows, then the rows run. "Now" is the server clock (NFR-6).
 * `status` / `cancel` / `openList` — only the order's subject, its account, its device; anything else is the one
 * `notFound()` body (AC-26). Emails are never logged.
 */
import type { CheckoutSession, Money, Order, Product } from '@time2fest/contracts';
import type { ApiFailure, ApiSuccess } from '../endpoints/types';
import { consentRecord, orderLocale } from '../domain/payments/consent';
import { giftTextsOf } from '../domain/gifts/text';
import type { GiftsService } from '../gifts/service';
import { applyEvent, wireStatus, type OrderEffect, type OrderEvent, type RefundReason } from '../domain/payments/order';
import { safeReturnPath } from '../domain/payments/returnPath';
import type { SiteRecord } from '../domain/site/snapshot';
import type { PassView } from '../domain/rights/passView';
import type { AccountFacts, RightsDb, RightsQuery } from '../rights/ports';
import type { CardTesting } from './cardTesting';
import { storeMarketing, type MarketingInput } from './metaCapi';
import type { CreemPort } from './ports';
import { canSee, ordersStore, seenByDeviceOnly, type OrderRow, type OrderViewer, type OrdersStore } from './store';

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
  /**
   * SPEC-19 [П-7] (AC-27, AC-28): the rights read port; with it `status` adds `accountNotice: 'setup'` for the buyer
   * account of a `paid` order whose profile has no nick. Absent → no notice.
   */
  accounts?: Pick<AccountFacts, 'hasNick'>;
  /**
   * SPEC-26: gift orders. `create` runs inside the start transaction; `byOrder` marks the Creem metadata and the wire.
   * Absent → a start with `gift` is `validation/invalid-input`.
   */
  gifts?: Pick<GiftsService, 'create' | 'byOrder'>;
  /** SPEC-27: absent → a start with `tier: 'streamer'` is `validation/invalid-input`. */
  streamers?: { isStreamer(accountId: string): Promise<boolean> };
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
    product?: Product | undefined;
    returnPath: string;
    clientId: string;
    priceVersion: number;
    consent: unknown;
    locale?: string | undefined;
    /** SPEC-26: buy as a gift (texts cleaned here, [Г3]). */
    gift?: { recipientName?: string | undefined; signature?: string | undefined } | undefined;
    /** Present = the buyer granted marketing cookies: stored for the Meta Conversions API `Purchase` (`metaCapi.ts`). */
    marketing?: MarketingInput | undefined;
  };
  /** The browser user agent (kept only with `marketing`). */
  userAgent?: string | null | undefined;
}

type Result<T> = ApiSuccess<T> | ApiFailure;

const fail = (code: ApiFailure['error']['code'], reason?: string): ApiFailure => ({ ok: false, error: reason === undefined ? { code } : { code, reason } });
const PAYMENTS_OFF = fail('unavailable', 'payments-off');
const SIGN_IN_REQUIRED = fail('unauthorized', 'sign-in-required');

/** The one `not_found` of the orders routes: same body for a foreign, unknown or malformed id (AC-26). */
export const notFound = (): ApiFailure => ({ ok: false, error: { code: 'not_found' } });

/** The wire view of an order row ([А2]: an auto-refund in progress is `paid`). */
export function toWire(row: OrderRow): Order {
  return {
    id: row.id,
    clientId: row.clientId,
    product: row.tier === 'streamer' ? { kind: 'pass', tier: 'streamer' } : { kind: 'pass' },
    status: wireStatus(row),
    price: { amount: row.priceCents, currency: row.currency },
    priceVersion: row.priceVersion,
    ...(row.pendingSince !== null ? { pendingSince: row.pendingSince } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(row.email !== null ? { email: row.email } : {}),
  };
}

/** The wire view for a viewer: without the buyer's email when only the shared device links them (S17-06). */
function wireFor(row: OrderRow, viewer: OrderViewer): Order {
  const wire = toWire(row);
  if (seenByDeviceOnly(row, viewer)) delete wire.email;
  return wire;
}

/** `<origin><safe path>?order=<id>` (AC-8, [А4]). */
export function successUrl(origin: string, returnPath: string, orderId: string): string {
  const url = new URL(safeReturnPath(returnPath), origin);
  url.searchParams.set('order', orderId);
  return url.toString();
}

export interface PaymentsService {
  /**
   * SPEC-19 AC-22: the buyer is a signed-in account with a verified email → its email (lower-cased); otherwise
   * `unauthorized`/`sign-in-required`. Read-only; the route asks it before any rate-row claim, `start` asks it first.
   */
  signInGate(input: Pick<StartInput, 'subject' | 'subjectKind'>): Promise<Result<string>>;
  start(input: StartInput): Promise<Result<CheckoutSession>>;
  /** SPEC-27 [С2]: the Streamer Pass price while it is really on sale (the conditions of `start`), else `null`. */
  streamerSale(): Promise<{ price: Money; priceVersion: number } | null>;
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

  /** Through the state machine (`flag-refund`, A17-02); `transition` publishes after commit. */
  async function flagRefund(id: string, reason: RefundReason): Promise<boolean> {
    const out = await transition(id, { type: 'flag-refund', reason });
    return out !== null && 'row' in out && out.changed;
  }

  /** `POST /v1/checkouts` for an `open` order, then `pending` (AC-7, AC-13). */
  /** The gift id of a gift order (SPEC-26), else `null`. */
  async function giftIdOf(orderId: string): Promise<string | null> {
    if (deps.gifts === undefined) return null;
    return (await deps.gifts.byOrder(orderId))?.id ?? null;
  }

  const withGift = (order: Order, giftId: string | null): Order => (giftId === null ? order : { ...order, gift: { id: giftId } });

  async function createSession(row: OrderRow, origin: string, creem: CreemPort): Promise<Result<CheckoutSession>> {
    const giftId = await giftIdOf(row.id);
    const outcome = await creem.createCheckout({
      productId: row.creemProductId,
      requestId: row.id,
      ...(row.email !== null ? { email: row.email } : {}),
      successUrl: successUrl(origin, row.returnPath, row.id),
      // SPEC-26 [Г2], В10: the same pass product, marked as a gift in the metadata.
      metadata: giftId === null ? { orderId: row.id } : { orderId: row.id, gift: '1' },
    });
    const now = deps.now();
    if (!outcome.ok || outcome.data.checkoutUrl === undefined) {
      deps.log.warn({ event: 'checkout-session', result: outcome.ok ? 'no-url' : outcome.kind, ...(outcome.ok ? {} : { status: outcome.status }) });
      return fail('unavailable');
    }
    const checkout = outcome.data;
    const moved = await transition(row.id, { type: 'session-created' }, () => ({ creemCheckoutId: checkout.id, pendingSince: now }));
    if (moved === null || !('row' in moved)) return fail('unavailable');
    return { ok: true, value: { order: withGift(toWire(moved.row), giftId), checkoutUrl: checkout.checkoutUrl as string } };
  }

  /** The session URL of a `pending` order (not stored: read back from Creem). */
  async function resume(row: OrderRow, creem: CreemPort): Promise<Result<CheckoutSession>> {
    if (row.creemCheckoutId === null) return fail('unavailable');
    const got = await creem.getCheckout(row.creemCheckoutId);
    if (!got.ok || got.data.checkoutUrl === undefined) return fail('unavailable');
    return { ok: true, value: { order: withGift(toWire(row), await giftIdOf(row.id)), checkoutUrl: got.data.checkoutUrl } };
  }

  /** The sale is open: before the sale end, both switches on, a pass selected, a Creem client (AC-10, AC-11). */
  async function saleOpen(now: number, tier: OrderRow['tier']): Promise<{ selection: NonNullable<SiteRecord['productSelections']['pass']>; creem: CreemPort } | null> {
    if (now >= deps.saleEnd()) return null;
    const record = await deps.site();
    const selection = record.productSelections[tier === 'streamer' ? 'pass:streamer' : 'pass'];
    const creem = deps.creem();
    if (!record.switches.payments || !record.switches.pass || selection === undefined || creem === undefined) return null;
    return { selection, creem };
  }

  async function existing(row: OrderRow, origin: string): Promise<Result<CheckoutSession>> {
    if (wireStatus(row) === 'paid' || row.status === 'refunded') return fail('conflict', 'pass-owned');
    if (row.status !== 'open' && row.status !== 'pending') return fail('conflict');
    // A repeat never bypasses a pause or the sale end (S17-09): no payable URL, no new session while off.
    const open = await saleOpen(deps.now(), row.tier ?? null);
    if (open === null) return PAYMENTS_OFF;
    return row.status === 'pending' ? resume(row, open.creem) : createSession(row, origin, open.creem);
  }

  /** The account's verified email, lower-cased; `null` for a guest, a missing user or an unverified/empty email. */
  async function verifiedEmail(db: RightsQuery, subjectKind: StartInput['subjectKind'], subject: string): Promise<string | null> {
    if (subjectKind !== 'account') return null;
    const res = await db.query<{ email: string | null; email_verified: boolean | null }>(
      `SELECT email, email_verified FROM users WHERE id::text = $1`,
      [subject],
    );
    const row = res.rows[0];
    const email = row?.email_verified === true && typeof row.email === 'string' ? row.email.trim().toLowerCase() : '';
    return email === '' ? null : email;
  }

  async function signInGate({ subject, subjectKind }: Pick<StartInput, 'subject' | 'subjectKind'>): Promise<Result<string>> {
    const email = await verifiedEmail(await deps.db(), subjectKind, subject);
    return email === null ? SIGN_IN_REQUIRED : { ok: true, value: email };
  }

  return {
    transition,
    flagRefund,
    signInGate,

    async streamerSale() {
      const open = await saleOpen(deps.now(), 'streamer');
      return open === null ? null : { price: { amount: open.selection.price.amount, currency: open.selection.price.currency }, priceVersion: open.selection.priceVersion };
    },

    async start({ subject, subjectKind, device, origin, ipDay, body, userAgent }) {
      const db = await deps.db();
      // SPEC-19 AC-22: first, before any insert or Creem call; AC-23: the order email is the account's own.
      const email = await verifiedEmail(db, subjectKind, subject);
      if (email === null) return SIGN_IN_REQUIRED;
      const accountId = subject;
      const now = deps.now();
      const consent = consentRecord(body.consent, now);
      if (consent === null) return fail('validation', 'invalid-input');
      // SPEC-26 [Г3]: a gift needs the gifts port; its name and signature are optional (owner 2026-12-19).
      const texts = body.gift === undefined ? null : giftTextsOf(body.gift);
      if (body.gift !== undefined && deps.gifts === undefined) return fail('validation', 'invalid-input');
      // SPEC-27 [С4]: the Streamer Pass is never a gift.
      const tier: OrderRow['tier'] = body.product?.tier === 'streamer' ? 'streamer' : null;
      if (tier !== null && (body.gift !== undefined || deps.streamers === undefined)) return fail('validation', 'invalid-input');

      const prior = await store.byClient(db, subject, body.clientId);
      if (prior !== null) return existing(prior, origin);

      const open = await saleOpen(now, tier);
      if (open === null) return PAYMENTS_OFF;
      const { selection, creem } = open;
      if (body.priceVersion !== selection.priceVersion) return fail('conflict', 'price-changed');

      if (deps.cardTesting !== undefined) {
        const admitted = await deps.cardTesting.admit({ subject, accountId, device, ipDay }, now);
        if (!admitted.ok) return admitted;
      }

      // S17-02: only the caller's own holdings answer `pass-owned` (the device's, the account's, the account's own email).
      // SPEC-26 [Г2]: a gift is bought for somebody else — the buyer's own pass does not matter.
      // SPEC-27 [С4]: the owner of a plain pass may buy the Streamer Pass; only an active streamer already has it.
      if (tier !== null) {
        if (await deps.streamers!.isStreamer(accountId)) return fail('conflict', 'pass-owned');
      } else if (texts === null) {
        if ((await deps.passes.view({ accountId, device })).hasPass) return fail('conflict', 'pass-owned');
        if (await deps.passes.passOwnedByEmail(email)) return fail('conflict', 'pass-owned');
      }

      const newOrder = {
        id: deps.newId(),
        clientId: body.clientId,
        subject,
        accountId,
        deviceId: device,
        email,
        tier,
        creemProductId: selection.productId,
        priceCents: selection.price.amount,
        priceVersion: selection.priceVersion,
        consentAge18At: consent.age18At,
        consentSupplyAt: consent.supplyAt,
        consentTextVersion: consent.textVersion,
        locale: orderLocale(body.locale),
        returnPath: safeReturnPath(body.returnPath),
        createdAt: now,
      };
      // The order and its gift row commit together (SPEC-26 AC-1): a gift order never exists without its token.
      const inserted = await db.tx(async (q) => {
        const row = await store.insert(q, newOrder);
        if (row !== null && texts !== null && deps.gifts !== undefined) {
          await deps.gifts.create(q, { orderId: row.id, buyerAccountId: accountId, texts, locale: row.locale, siteOrigin: origin, createdAt: now });
        }
        if (row !== null && body.marketing !== undefined) await storeMarketing(q, row.id, body.marketing, userAgent ?? null, now);
        return row;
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
      const giftId = await giftIdOf(row.id);
      const wire = withGift(wireFor(row, viewer), giftId);
      // Derived on each read, never stored: it disappears once a nick is saved. Only the buyer account itself sees it.
      const setup =
        wire.status === 'paid' && viewer.accountId !== null && row.accountId === viewer.accountId && deps.accounts !== undefined && !(await deps.accounts.hasNick(viewer.accountId));
      return { ok: true, value: setup ? { ...wire, accountNotice: 'setup' } : wire };
    },

    async cancel(id, viewer) {
      const row = await store.byId(await deps.db(), id);
      if (row === null || !canSee(row, viewer)) return notFound();
      const out = await transition(id, { type: 'cancel' }, () => ({}));
      if (out === null) return notFound();
      if ('refuse' in out) return fail('conflict', out.refuse);
      return { ok: true, value: wireFor(out.row, viewer) };
    },

    async openList(viewer) {
      const rows = await store.openFor(await deps.db(), viewer);
      return { ok: true, value: rows.map((r) => wireFor(r, viewer)) };
    },
  };
}

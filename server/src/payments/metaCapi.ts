/**
 * Meta Conversions API for the New Year Pass (owner decision 2026-12-21), ring 3.
 * The purchase happens on Creem's hosted page, so the browser pixel never sees it; the server reports `Purchase` when
 * the Creem webhook `checkout.completed` turns an order `paid`.
 * - Consent: only orders with an `order_marketing` row (written at checkout start when the buyer had granted the
 *   "marketing" cookie category, `storeMarketing`). No row → nothing is sent.
 * - Live only: `CREEM_MODE=live`; test-mode orders (and Creem's "send test event", which matches no order) never reach Meta.
 * - Token `META_CAPI_TOKEN`; missing → nothing sent, one log line per process. `META_CAPI_TEST_EVENT_CODE` adds
 *   `test_event_code` (Events Manager → Test events).
 * - Fire-and-forget: never awaited by the processor, bounded by a timeout, every failure only logged (never the token,
 *   never the email). A failure never touches the order, the pass or the webhook answer.
 * - What goes to Meta: event time, `event_id` (Creem order id, else checkout id, else ours — stable for dedup), the page
 *   URL, value/currency, and in `user_data` only the SHA-256 of the lower-cased email, the browser user agent, `fbp`, `fbc`.
 *   No raw address: the server never sees the client IP (the edge gate passes a daily fingerprint only).
 * - The `order_marketing` row is deleted when used (sent or not) and after `RETENTION_MS` in any case.
 */
import { createHash } from 'node:crypto';
import type { RightsDb, RightsQuery } from '../rights/ports';
import type { OrderRow } from './store';

export const META_PIXEL_ID = '797746076568797';
export const META_GRAPH_VERSION = 'v21.0';
export const META_EVENTS_URL = `https://graph.facebook.com/${META_GRAPH_VERSION}/${META_PIXEL_ID}/events`;
/** The public site the purchase started on. */
export const SITE_ORIGIN = 'https://time2fest.com';
export const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 5_000;
const UA_MAX = 512;

export interface MarketingInput {
  fbp?: string | undefined;
  fbc?: string | undefined;
}

export interface MarketingRow {
  fbp: string | null;
  fbc: string | null;
  userAgent: string | null;
}

/** At checkout start, inside the order's transaction: the consent row (present = consent). */
export async function storeMarketing(q: RightsQuery, orderId: string, input: MarketingInput, userAgent: string | null, now: number): Promise<void> {
  const ua = userAgent === null || userAgent === '' ? null : userAgent.slice(0, UA_MAX);
  await q.query(
    `INSERT INTO order_marketing (order_id, fbp, fbc, user_agent, created_at) VALUES ($1::uuid, $2, $3, $4, $5) ON CONFLICT (order_id) DO NOTHING`,
    [orderId, input.fbp ?? null, input.fbc ?? null, ua, now],
  );
}

/** Takes (reads and deletes) the order's consent row; also drops rows past retention. */
export async function takeMarketing(q: RightsQuery, orderId: string, now: number): Promise<MarketingRow | null> {
  await q.query(`DELETE FROM order_marketing WHERE created_at < $1`, [now - RETENTION_MS]);
  const res = await q.query<{ fbp: string | null; fbc: string | null; user_agent: string | null }>(
    `DELETE FROM order_marketing WHERE order_id = $1::uuid RETURNING fbp, fbc, user_agent`,
    [orderId],
  );
  const r = res.rows[0];
  return r === undefined ? null : { fbp: r.fbp, fbc: r.fbc, userAgent: r.user_agent };
}

export const sha256Hex = (v: string): string => createHash('sha256').update(v).digest('hex');

/** The Graph API body (without the token) for one paid order. */
export function purchasePayload(order: OrderRow, m: MarketingRow, testEventCode?: string): Record<string, unknown> {
  const email = (order.email ?? order.providerEmail ?? '').trim().toLowerCase();
  const cents = order.paidAmountCents ?? order.priceCents;
  const currency = (order.paidCurrency ?? order.currency).toUpperCase();
  const userData: Record<string, unknown> = {};
  if (email !== '') userData.em = [sha256Hex(email)];
  if (m.userAgent !== null) userData.client_user_agent = m.userAgent;
  if (m.fbp !== null) userData.fbp = m.fbp;
  if (m.fbc !== null) userData.fbc = m.fbc;
  const eventTime = Math.floor((order.paidAt ?? order.updatedAt) / 1000);
  return {
    data: [
      {
        event_name: 'Purchase',
        event_time: eventTime,
        event_id: order.creemOrderId ?? order.creemCheckoutId ?? order.id,
        action_source: 'website',
        event_source_url: new URL(order.returnPath || '/', SITE_ORIGIN).toString(),
        user_data: userData,
        custom_data: { value: cents / 100, currency, content_ids: ['new-year-pass'], content_type: 'product', num_items: 1 },
      },
    ],
    ...(testEventCode ? { test_event_code: testEventCode } : {}),
  };
}

export interface MetaCapiDeps {
  db(): Promise<RightsDb>;
  now(): number;
  /** `CREEM_MODE === 'live'`. */
  live(): boolean;
  token(): string | undefined;
  testEventCode(): string | undefined;
  fetch?: typeof fetch;
  timeoutMs?: number;
  log: { info(fields: Record<string, unknown>): void; warn(fields: Record<string, unknown>): void };
}

export interface MetaCapi {
  /** Never throws, never awaited by the caller; resolves when done (tests await it). */
  onPaid(order: OrderRow): Promise<void>;
}

export function createMetaCapi(deps: MetaCapiDeps): MetaCapi {
  let warnedNoToken = false;
  const doFetch = deps.fetch ?? ((input: string, init?: RequestInit) => globalThis.fetch(input, init));

  async function run(order: OrderRow): Promise<void> {
    if (!deps.live()) return;
    const token = deps.token();
    if (token === undefined || token === '') {
      if (!warnedNoToken) {
        warnedNoToken = true;
        deps.log.info({ event: 'meta-capi', result: 'no-token' });
      }
      return;
    }
    const db = await deps.db();
    const m = await takeMarketing(db, order.id, deps.now());
    if (m === null) return; // no marketing consent at checkout start
    const body = { ...purchasePayload(order, m, deps.testEventCode() || undefined), access_token: token };
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), deps.timeoutMs ?? TIMEOUT_MS);
    t.unref?.();
    try {
      const res = await doFetch(META_EVENTS_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      if (res.ok) deps.log.info({ event: 'meta-capi', result: 'sent', orderId: order.id });
      else deps.log.warn({ event: 'meta-capi', result: 'http-error', status: res.status, orderId: order.id });
    } finally {
      clearTimeout(t);
    }
  }

  return {
    onPaid(order) {
      return run(order).catch((err: unknown) => {
        deps.log.warn({ event: 'meta-capi', result: 'failed', orderId: order.id, error: err instanceof Error ? err.name : 'unknown' });
      });
    },
  };
}

/**
 * SPEC-17 [А1]: our own Creem client — `fetch` only, header `x-api-key`, 5 s timeout, guarded JSON, small zod
 * schemas. Never sends `custom_price` (the $7 lives on the product); never logs or returns bodies (NFR-7).
 */
import { z } from 'zod';
import { isAllowedCheckoutUrl, isLoopbackOrigin } from '../domain/payments/checkoutUrl';
import { isProviderFailure } from '../domain/payments/failure';
import type {
  CreateCheckoutInput,
  CreemCallReport,
  CreemCheckout,
  CreemOutcome,
  CreemPort,
  CreemProduct,
  CreemTransaction,
  CreemTransactionPage,
  SearchTransactionsInput,
} from './ports';

export const CREEM_TIMEOUT_MS = 5_000;

/** Origin by mode; the `/v1` prefix is added by the client. `CREEM_API_BASE` (the fake) replaces it in the `test` class. */
export function creemBaseUrl(mode: 'test' | 'live'): string {
  return mode === 'live' ? 'https://api.creem.io' : 'https://test-api.creem.io';
}

const idOrObject = z.union([z.string(), z.looseObject({ id: z.string() })]);
type IdOrObject = z.infer<typeof idOrObject>;
const idOf = (v: IdOrObject | undefined | null): string | undefined =>
  v === undefined || v === null ? undefined : typeof v === 'string' ? v : v.id;

const checkoutSchema = z.looseObject({
  id: z.string().min(1),
  status: z.enum(['pending', 'processing', 'completed', 'expired']),
  checkout_url: z.string().nullish(),
  request_id: z.string().nullish(),
  product: idOrObject.nullish(),
  product_id: z.string().nullish(),
  order: z.union([z.string(), z.looseObject({ id: z.string(), transaction: idOrObject.nullish() })]).nullish(),
  customer: z.union([z.string(), z.looseObject({ email: z.string().nullish() })]).nullish(),
  transaction: idOrObject.nullish(),
});

const productSchema = z.looseObject({
  id: z.string().min(1),
  price: z.number().int(),
  currency: z.enum(['EUR', 'USD']),
  status: z.enum(['active', 'archived']),
  billing_type: z.string().nullish(),
  tax_mode: z.string().nullish(),
});

const transactionSchema = z.looseObject({
  id: z.string().min(1),
  amount: z.number(),
  amount_paid: z.number().nullish(),
  currency: z.string(),
  type: z.string(),
  status: z.string(),
  refunded_amount: z.number().nullish(),
  created_at: z.number(),
  order: idOrObject.nullish(),
  customer: idOrObject.nullish(),
});

const pageSchema = z.looseObject({
  items: z.array(transactionSchema),
  pagination: z.looseObject({
    total_records: z.number(),
    total_pages: z.number(),
    current_page: z.number(),
    next_page: z.number().nullable(),
  }),
});

const refundSchema = z.looseObject({ status: z.enum(['pending', 'requiresAction', 'succeeded', 'failed', 'canceled']) });

/**
 * `allowLoopback` — the fake's loopback pay page is accepted (the client's own base is loopback). Any other
 * `checkout_url` than `https://*.creem.io` is dropped, so the start answers `no-url` (S17-03).
 */
function mapCheckout(c: z.infer<typeof checkoutSchema>, allowLoopback: boolean): CreemCheckout {
  const out: CreemCheckout = { id: c.id, status: c.status };
  if (c.checkout_url && isAllowedCheckoutUrl(c.checkout_url, allowLoopback)) out.checkoutUrl = c.checkout_url;
  if (c.request_id) out.requestId = c.request_id;
  const order = c.order;
  const orderId = idOf(order);
  if (orderId) out.orderId = orderId;
  // The completed checkout embeds the order; the order's `transaction` is the transaction id.
  const tx = idOf(c.transaction) ?? (order && typeof order === 'object' ? idOf(order.transaction) : undefined);
  if (tx) out.transactionId = tx;
  const email = typeof c.customer === 'object' && c.customer !== null ? c.customer.email : undefined;
  if (email) out.customerEmail = email;
  const pid = idOf(c.product) ?? c.product_id ?? undefined;
  if (pid) out.productId = pid;
  return out;
}

function mapTransaction(t: z.infer<typeof transactionSchema>): CreemTransaction {
  const out: CreemTransaction = { id: t.id, amount: t.amount, currency: t.currency, type: t.type, status: t.status, createdAt: t.created_at };
  if (t.amount_paid != null) out.amountPaid = t.amount_paid;
  if (t.refunded_amount != null) out.refundedAmount = t.refunded_amount;
  const o = idOf(t.order);
  if (o) out.orderId = o;
  const c = idOf(t.customer);
  if (c) out.customerId = c;
  return out;
}

export interface CreemClientOptions {
  /** Origin without `/v1`: `creemBaseUrl(mode)` or the address of the fake. */
  baseUrl: string;
  apiKey: string;
  fetch: typeof fetch;
  timeoutMs?: number;
  onOutcome?: (report: CreemCallReport) => void;
}

export function createCreemClient(opts: CreemClientOptions): CreemPort {
  const base = opts.baseUrl.replace(/\/+$/, '');
  const timeoutMs = opts.timeoutMs ?? CREEM_TIMEOUT_MS;
  // Only a client of the fake (loopback base, `test` class) may hand out a loopback pay page.
  const mapCk = (c: z.infer<typeof checkoutSchema>) => mapCheckout(c, isLoopbackOrigin(base));

  async function call<R, T>(
    op: string,
    method: 'GET' | 'POST',
    path: string,
    query: Record<string, string | number | undefined>,
    body: unknown,
    schema: z.ZodType<R>,
    map: (r: R) => T,
  ): Promise<CreemOutcome<T>> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined) qs.set(k, String(v));
    const url = `${base}/v1${path}${qs.size > 0 ? `?${qs.toString()}` : ''}`;
    const ctl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ctl.abort();
    }, timeoutMs);
    const report = (o: CreemOutcome<T>): CreemOutcome<T> => {
      try {
        opts.onOutcome?.(
          o.ok
            ? { op, ok: true, providerFailure: false }
            : { op, ok: false, providerFailure: o.providerFailure, kind: o.kind, ...(o.status !== undefined ? { status: o.status } : {}) },
        );
      } catch {
        // A reporting hook must never break a payment call.
      }
      return o;
    };
    try {
      const res = await opts.fetch(url, {
        method,
        headers: { 'x-api-key': opts.apiKey, accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: ctl.signal,
      });
      let json: unknown;
      let parsedOk = true;
      try {
        json = await res.json();
      } catch {
        if (timedOut) return report({ ok: false, kind: 'timeout', providerFailure: true });
        parsedOk = false;
      }
      if (!res.ok) {
        return report({ ok: false, kind: 'http', status: res.status, providerFailure: isProviderFailure({ kind: 'http', status: res.status }) });
      }
      const parsed = parsedOk ? schema.safeParse(json) : undefined;
      if (!parsed?.success) {
        return report({ ok: false, kind: 'http', status: res.status, providerFailure: isProviderFailure({ kind: 'http', status: res.status, unparseable: true }) });
      }
      return report({ ok: true, data: map(parsed.data) });
    } catch {
      return report(timedOut ? { ok: false, kind: 'timeout', providerFailure: true } : { ok: false, kind: 'network', providerFailure: true });
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    createCheckout: (input: CreateCheckoutInput) =>
      call(
        'createCheckout',
        'POST',
        '/checkouts',
        {},
        {
          product_id: input.productId,
          request_id: input.requestId,
          success_url: input.successUrl,
          metadata: input.metadata,
          ...(input.email !== undefined ? { customer: { email: input.email } } : {}),
        },
        checkoutSchema,
        mapCk,
      ),
    getCheckout: (id) => call('getCheckout', 'GET', '/checkouts', { checkout_id: id }, undefined, checkoutSchema, mapCk),
    getProduct: (id) =>
      call('getProduct', 'GET', `/products/${encodeURIComponent(id)}`, {}, undefined, productSchema, (p): CreemProduct => ({
        id: p.id,
        price: p.price,
        currency: p.currency,
        status: p.status,
        ...(p.billing_type ? { billingType: p.billing_type } : {}),
        ...(p.tax_mode ? { taxMode: p.tax_mode } : {}),
      })),
    getTransaction: (id) => call('getTransaction', 'GET', '/transactions', { transaction_id: id }, undefined, transactionSchema, mapTransaction),
    searchTransactions: (q: SearchTransactionsInput) =>
      call(
        'searchTransactions',
        'GET',
        '/transactions/search',
        {
          created_after: q.createdAfter,
          created_before: q.createdBefore,
          status: q.status,
          product_id: q.productId,
          page_number: q.pageNumber,
          page_size: q.pageSize,
        },
        undefined,
        pageSchema,
        (p): CreemTransactionPage => ({
          items: p.items.map(mapTransaction),
          totalRecords: p.pagination.total_records,
          totalPages: p.pagination.total_pages,
          currentPage: p.pagination.current_page,
          nextPage: p.pagination.next_page,
        }),
      ),
    refund: (transactionId) =>
      call('refund', 'POST', '/refunds', {}, { transaction_id: transactionId }, refundSchema, (r) => ({ status: r.status })),
  };
}

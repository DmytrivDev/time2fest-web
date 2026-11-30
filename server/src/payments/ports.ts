/**
 * SPEC-17 ring-3 port to Creem (merchant of record). The adapter is `creem.ts`; tests inject a fetch or use
 * `fakes/creem`. Every call returns an outcome and never throws; outcomes carry kind and status only — never a
 * request or response body (NFR-7).
 */

export type CreemOutcome<T> =
  | { ok: true; data: T }
  | { ok: false; kind: 'timeout' | 'network' | 'http'; status?: number; providerFailure: boolean };

/** What `onOutcome` sees after every call (feeds the failure window, [П-8]); no payload. */
export interface CreemCallReport {
  op: string;
  ok: boolean;
  providerFailure: boolean;
  kind?: 'timeout' | 'network' | 'http';
  status?: number;
}

export interface CreemProduct {
  id: string;
  /** Integer cents. */
  price: number;
  currency: 'EUR' | 'USD';
  status: 'active' | 'archived';
  billingType?: string;
  taxMode?: string;
}

export type CreemCheckoutStatus = 'pending' | 'processing' | 'completed' | 'expired';

export interface CreemCheckout {
  id: string;
  status: CreemCheckoutStatus;
  checkoutUrl?: string;
  requestId?: string;
  /** Provider order id once the checkout is completed. */
  orderId?: string;
  /** Provider transaction id once the checkout is completed. */
  transactionId?: string;
  customerEmail?: string;
  productId?: string;
}

export interface CreemTransaction {
  id: string;
  amount: number;
  amountPaid?: number;
  currency: string;
  /** `payment` for a one-time purchase. */
  type: string;
  /** pending, paid, refunded, partialRefund, chargedBack (also `chargeback` in filters), declined, canceled, void, ... */
  status: string;
  refundedAmount?: number;
  /** Epoch milliseconds. */
  createdAt: number;
  orderId?: string;
  customerId?: string;
}

export interface CreemTransactionPage {
  items: CreemTransaction[];
  totalRecords: number;
  totalPages: number;
  currentPage: number;
  nextPage: number | null;
}

export type CreemRefundStatus = 'pending' | 'requiresAction' | 'succeeded' | 'failed' | 'canceled';

export interface CreateCheckoutInput {
  productId: string;
  /** Our order id. */
  requestId: string;
  email?: string;
  successUrl: string;
  metadata: Record<string, string>;
}

export interface SearchTransactionsInput {
  createdAfter?: string;
  createdBefore?: string;
  status?: string;
  productId?: string;
  pageNumber?: number;
  pageSize?: number;
}

export interface CreemPort {
  createCheckout(input: CreateCheckoutInput): Promise<CreemOutcome<CreemCheckout>>;
  getCheckout(checkoutId: string): Promise<CreemOutcome<CreemCheckout>>;
  getProduct(productId: string): Promise<CreemOutcome<CreemProduct>>;
  getTransaction(transactionId: string): Promise<CreemOutcome<CreemTransaction>>;
  searchTransactions(input: SearchTransactionsInput): Promise<CreemOutcome<CreemTransactionPage>>;
  /** Full refund of the payment; partial refunds are dashboard-only. */
  refund(transactionId: string): Promise<CreemOutcome<{ status: CreemRefundStatus }>>;
}

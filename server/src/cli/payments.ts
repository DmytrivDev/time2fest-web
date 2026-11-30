/**
 * `pnpm run payments <refund --order <id> | status --order <id>>` (SPEC-17 W23; AC-59, Spec follow-up 8). Ring 4 entry
 * point for the real Test Mode cycle on the rehearsal node (which has no test doors).
 *
 * - Only with `CREEM_MODE=test`; anything else → exit 2 BEFORE the container is built (no database connection).
 * - `refund` marks a `paid` order for a refund with reason `merchant` (`flagRefund`) and runs `requestAutoRefund`
 *   (one `POST /v1/refunds`); the order becomes `refunded` only when `refund.created` arrives.
 * - `status` prints ids and states only (no email, no amounts of other orders).
 * Output: the LAST non-empty stdout line is one JSON object. Exit codes: 0 done, 2 refused (mode, usage), 1 failed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RawEnv } from '../platform/env';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const PAYMENTS_USAGE = 'usage: payments refund --order <uuid> | status --order <uuid>';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PaymentsCommand = { cmd: 'refund' | 'status'; orderId: string };

export function parsePaymentsArgs(argv: readonly string[]): { ok: true; command: PaymentsCommand } | { ok: false; message: string } {
  const [verb, flag, id, ...rest] = argv;
  if ((verb !== 'refund' && verb !== 'status') || flag !== '--order' || id === undefined || !UUID.test(id) || rest.length > 0) {
    return { ok: false, message: `payments: bad arguments; ${PAYMENTS_USAGE}` };
  }
  return { ok: true, command: { cmd: verb, orderId: id.toLowerCase() } };
}

/** The order fields `status` prints: ids and states only. */
export interface OrderStatusView {
  id: string;
  status: string;
  internal: string | null;
  refundReason: string | null;
  creemCheckoutId: string | null;
  creemTransactionId: string | null;
  refundAttempts: number;
}

export interface PaymentsCliPorts {
  status(orderId: string): Promise<OrderStatusView | null>;
  /** `flagRefund(id, 'merchant')` (a `paid` order without a mark) — `false` when not in that state. */
  flag(orderId: string): Promise<boolean>;
  requestAutoRefund(orderId: string): Promise<'requested' | 'due' | 'skipped'>;
  close(): Promise<void>;
}

export interface PaymentsCliIo {
  out(line: string): void;
  err(line: string): void;
}

export async function runPaymentsCli(argv: readonly string[], env: RawEnv, io: PaymentsCliIo, open: () => Promise<PaymentsCliPorts>): Promise<number> {
  const refuse = (code: string, message: string) => {
    io.err(message);
    io.out(JSON.stringify({ ok: false, error: { code } }));
    return 2;
  };
  if (env.CREEM_MODE !== 'test') return refuse('mode', 'payments: only with CREEM_MODE=test');
  const parsed = parsePaymentsArgs(argv);
  if (!parsed.ok) return refuse('usage', parsed.message);
  const ports = await open();
  try {
    const { cmd, orderId } = parsed.command;
    const before = await ports.status(orderId);
    if (before === null) {
      io.out(JSON.stringify({ ok: false, error: { code: 'not_found' } }));
      return 1;
    }
    if (cmd === 'status') {
      io.out(JSON.stringify({ ok: true, order: before }));
      return 0;
    }
    const flagged = await ports.flag(orderId);
    const result = await ports.requestAutoRefund(orderId);
    const after = await ports.status(orderId);
    io.out(JSON.stringify({ ok: result !== 'skipped', flagged, result, order: after }));
    return result === 'skipped' ? 1 : 0;
  } finally {
    await ports.close();
  }
}

async function openPorts(raw: RawEnv): Promise<PaymentsCliPorts> {
  const [{ createDeps, payloadOf }, { paymentsOf, paymentsRefundsOf }, { rightsDbOf }, { ordersStore }] = await Promise.all([
    import('../container'),
    import('../endpoints/deps'),
    import('../auth/pool'),
    import('../payments/store'),
  ]);
  const deps = createDeps(raw);
  const payload = payloadOf(deps);
  return {
    async status(orderId) {
      const row = await ordersStore.byId(await rightsDbOf(deps), orderId);
      if (row === null) return null;
      const { id, status, internal, refundReason, creemCheckoutId, creemTransactionId, refundAttempts } = row;
      return { id, status, internal, refundReason, creemCheckoutId, creemTransactionId, refundAttempts };
    },
    flag: (orderId) => paymentsOf(deps).flagRefund(orderId, 'merchant'),
    requestAutoRefund: (orderId) => paymentsRefundsOf(deps).requestAutoRefund(orderId),
    close: () =>
      payload()
        .then((p) => p.destroy())
        .catch(() => undefined),
  };
}

async function main(argv: readonly string[]): Promise<number> {
  const envFile = path.join(serverDir, '.env.local');
  if (process.env.DATABASE_URI === undefined && fs.existsSync(envFile)) process.loadEnvFile(envFile);
  const io: PaymentsCliIo = { out: (l) => process.stdout.write(`${l}\n`), err: (l) => process.stderr.write(`${l}\n`) };
  return runPaymentsCli(argv, process.env, io, () => openPorts(process.env));
}

const isEntry = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err: unknown) => {
      // The error name only: a message may carry a connection string.
      process.stderr.write(`payments: failed (${err instanceof Error ? err.name : 'error'})\n`);
      process.stdout.write(`${JSON.stringify({ ok: false, error: { code: 'failed' } })}\n`);
      process.exit(1);
    },
  );
}

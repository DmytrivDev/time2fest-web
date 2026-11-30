/**
 * SPEC-17 W23 (AC-59): `pnpm run payments` — refuses unless `CREEM_MODE=test` before opening any port; argument
 * parsing; `refund` flags the order `merchant` then requests the refund; `status` prints ids and states only.
 */
import { describe, expect, it, vi } from 'vitest';
import { parsePaymentsArgs, runPaymentsCli, type PaymentsCliPorts } from '../../src/cli/payments';

const ID = '5d6e7f80-91a2-4b3c-8d4e-5f60718293a4';
const view = { id: ID, status: 'paid', internal: null, refundReason: null, creemCheckoutId: 'ch_1', creemTransactionId: 'tran_1', refundAttempts: 0 };

function io() {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (l: string) => out.push(l), err: (l: string) => err.push(l) }, out, err };
}

function ports(): PaymentsCliPorts & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    status: async () => view,
    flag: async () => {
      calls.push('flag');
      return true;
    },
    requestAutoRefund: async () => {
      calls.push('refund');
      return 'requested';
    },
    close: async () => undefined,
  };
}

describe('payments CLI (AC-59)', () => {
  it.each([{}, { CREEM_MODE: 'live' }, { CREEM_MODE: 'TEST' }])('refuses without CREEM_MODE=test, no port opened (%o)', async (env) => {
    const open = vi.fn(async () => ports());
    const t = io();
    expect(await runPaymentsCli(['refund', '--order', ID], env, t.io, open)).toBe(2);
    expect(open).not.toHaveBeenCalled();
    expect(JSON.parse(t.out.at(-1)!)).toEqual({ ok: false, error: { code: 'mode' } });
  });

  it('parses refund/status --order <uuid> only', () => {
    expect(parsePaymentsArgs(['refund', '--order', ID])).toEqual({ ok: true, command: { cmd: 'refund', orderId: ID } });
    expect(parsePaymentsArgs(['status', '--order', ID.toUpperCase()])).toEqual({ ok: true, command: { cmd: 'status', orderId: ID } });
    for (const bad of [[], ['refund'], ['refund', '--order', 'x'], ['delete', '--order', ID], ['refund', '--order', ID, 'extra']]) {
      expect(parsePaymentsArgs(bad).ok).toBe(false);
    }
  });

  it('refund: flag (merchant) then one refund request; status: ids and states only', async () => {
    const p = ports();
    const t = io();
    expect(await runPaymentsCli(['refund', '--order', ID], { CREEM_MODE: 'test' }, t.io, async () => p)).toBe(0);
    expect(p.calls).toEqual(['flag', 'refund']);
    expect(JSON.parse(t.out.at(-1)!)).toMatchObject({ ok: true, flagged: true, result: 'requested' });

    const s = io();
    expect(await runPaymentsCli(['status', '--order', ID], { CREEM_MODE: 'test' }, s.io, async () => ports())).toBe(0);
    const printed = JSON.parse(s.out.at(-1)!) as { order: Record<string, unknown> };
    expect(Object.keys(printed.order).sort()).toEqual(Object.keys(view).sort());
    expect(s.out.join('\n')).not.toMatch(/@/);
  });
});

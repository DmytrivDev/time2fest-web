/** SPEC-19 (owner rule 2026-12-02): an `account-deleted` order change never makes a `pay` item. */
import { describe, expect, it, vi } from 'vitest';
import { deliverOrderChanged, type PayNotifDeps } from '../../src/notifications/payments';

describe('pay notifications skip reason account-deleted', () => {
  it.each(['refund-started', 'refunded'] as const)('%s → nothing created, no account read', async (change) => {
    const create = vi.fn();
    const userExists = vi.fn();
    const hasNick = vi.fn();
    const deps = { service: { create }, accounts: { userExists, hasNick }, now: () => 1, alarm: { raise: vi.fn() }, log: { warn: vi.fn() } } as unknown as PayNotifDeps;
    await deliverOrderChanged(deps, { subject: 's', accountId: 'a', orderId: 'o1', season: '2027', change, reason: 'account-deleted' });
    expect(create).not.toHaveBeenCalled();
    expect(userExists).not.toHaveBeenCalled();
    expect(hasNick).not.toHaveBeenCalled();
  });
});

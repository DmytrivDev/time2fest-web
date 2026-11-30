/** SPEC-17 S17-06: who sees an order; the shared device alone opens only a guest order and never shows its email. */
import { describe, expect, it } from 'vitest';
import { canSee, seenByDeviceOnly, type OrderRow } from '../../src/payments/store';

const ACC = '00000000-0000-4000-8000-000000000001';
const row = (over: Partial<OrderRow>): OrderRow => ({ subject: 'g-1', accountId: null, deviceId: 'dev-1', erasedAt: null, ...over }) as OrderRow;
const viewer = (over: Partial<{ subject: string; device: string; accountId: string | null }> = {}) => ({ subject: 'other', device: 'dev-1', accountId: null, ...over });

describe('order access', () => {
  it('a guest order: the same device sees it, without the email', () => {
    expect(canSee(row({}), viewer())).toBe(true);
    expect(seenByDeviceOnly(row({}), viewer())).toBe(true);
    expect(seenByDeviceOnly(row({}), viewer({ subject: 'g-1' }))).toBe(false);
  });

  it('an account order is not opened by the device alone', () => {
    const r = row({ accountId: ACC });
    expect(canSee(r, viewer())).toBe(false);
    expect(canSee(r, viewer({ accountId: ACC }))).toBe(true);
    expect(seenByDeviceOnly(r, viewer({ accountId: ACC }))).toBe(false);
  });

  it('another device and an erased order are not seen', () => {
    expect(canSee(row({}), viewer({ device: 'dev-2' }))).toBe(false);
    expect(canSee(row({ erasedAt: 1 }), viewer({ subject: 'g-1' }))).toBe(false);
  });
});

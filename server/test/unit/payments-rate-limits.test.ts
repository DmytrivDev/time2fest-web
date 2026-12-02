/** SPEC-17 W8 (AC-12, AC-14, AC-26, AC-38): the payment rate rows exist with the planned windows. */
import { describe, expect, it } from 'vitest';
import { rateLimitRegistry } from '../../src/registries/rateLimits';

const row = (key: string) => rateLimitRegistry.find((r) => r.key === key);

describe('payments rate limits', () => {
  it.each([
    ['checkout-start', 5, 60_000, ['subject'], 'fail-closed'],
    ['checkout-start-day', 20, 86_400_000, ['subject'], 'fail-closed'],
    ['checkout-start-ip', 10, 60_000, [], 'fail-closed'],
    ['checkout-start-ip-day', 50, 86_400_000, [], 'fail-closed'],
    ['checkout-start-tight', 1, 600_000, ['subject', 'ipDay'], 'fail-closed'],
    ['creem-webhook', 600, 60_000, ['ipDay'], 'memory'],
    ['orders-read', 60, 60_000, ['subject'], 'memory'],
    ['notif-list', 120, 60_000, ['subject', 'device'], 'memory'],
    ['notif-read', 30, 60_000, ['subject'], 'memory'],
    ['notif-settings', 20, 60_000, ['subject'], 'memory'],
    ['orders-cancel', 10, 60_000, ['subject'], 'fail-closed'],
  ])('%s', (key, limit, windowMs, keys, onStoreDown) => {
    expect(row(key)).toMatchObject({ limit, windowMs, keys, onStoreDown });
  });

  it('the registry stays sorted', () => {
    const keys = rateLimitRegistry.map((r) => r.key);
    expect(keys).toEqual([...keys].sort());
  });
});

/**
 * Пакет 4.23 (рішення власника 2026-12-04): після оплати паса дзвіночок одразу отримує позначку непрочитаного — сесія
 * й список сповіщень перечитуються (сервер кладе «оплату зараховано» подією шини трохи пізніше за оплату).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authSession } from '@/lib/api/hooks/auth';
import { notifInbox } from '@/lib/api/hooks/notifications';
import { PAYMENT_NOTIF_REFRESH_MS, refreshAfterPayment } from '@/lib/prelaunch/deviceSession';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Сповіщення після оплати (пакет 4.23)', () => {
  it('свіжа сесія, далі список сповіщень — одразу й ще кілька разів', async () => {
    vi.useFakeTimers();
    const session = vi.spyOn(authSession, 'refresh').mockResolvedValue();
    const inbox = vi.spyOn(notifInbox, 'refresh').mockResolvedValue();
    refreshAfterPayment();
    expect(session).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(inbox).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(Math.max(...PAYMENT_NOTIF_REFRESH_MS));
    expect(inbox).toHaveBeenCalledTimes(PAYMENT_NOTIF_REFRESH_MS.length);
  });
});

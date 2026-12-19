/**
 * Правка власника 2026-12-19: «Чекаємо підтвердження» не вічне («Скасувати», межа часу, «Повернутися до оплати»).
 */
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fail, ok } from '@/lib/api/result';
import { getService } from '@/lib/api/services';
import { useAuthStore } from '@/stores/auth';
import { PASS_WAIT_MAX_MS, usePassStore } from '@/stores/pass';

const T0 = Date.UTC(2026, 11, 28, 18, 0, 0);
describe('stores/pass — правки 2026-12-19', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    usePassStore.getState().reset();
    useAuthStore.getState().signInGoogle(T0);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('«Скасувати»: форма одразу (режим лишається), замовлення скасовано на сервері', async () => {
    const cancel = vi.spyOn(getService('checkout'), 'cancel').mockResolvedValue(fail('network'));
    usePassStore.setState({ phase: 'pending', mode: 'gift', clientId: 'pass-x', orderId: 'ord-x', checkoutUrl: 'https://creem.io/checkout/x', startedAt: T0 });
    await act(async () => {
      await usePassStore.getState().cancel();
    });
    const st = usePassStore.getState();
    expect(st.phase).toBe('form');
    expect(st.mode).toBe('gift');
    expect(st.clientId).toBeUndefined();
    expect(st.checkoutUrl).toBeUndefined();
    expect(cancel).toHaveBeenCalledWith('ord-x');
  });

  it('«Скасувати» без id замовлення: шукаємо його серед незавершених', async () => {
    vi.spyOn(getService('checkout'), 'open').mockResolvedValue(ok([{ id: 'ord-y', clientId: 'pass-y' } as never]));
    const cancel = vi.spyOn(getService('checkout'), 'cancel').mockResolvedValue(fail('network'));
    usePassStore.setState({ phase: 'pending', clientId: 'pass-y', startedAt: T0 });
    await act(async () => {
      await usePassStore.getState().cancel();
    });
    expect(cancel).toHaveBeenCalledWith('ord-y');
  });

  it('незавершена оплата, старша за межу (чи без часу старту), після перезавантаження — форма', () => {
    const open = vi.spyOn(getService('checkout'), 'open');
    usePassStore.setState({ phase: 'pending', clientId: 'pass-z', startedAt: Date.now() - PASS_WAIT_MAX_MS - 1 });
    usePassStore.getState().resume();
    expect(usePassStore.getState().phase).toBe('form');
    usePassStore.setState({ phase: 'pending', clientId: 'pass-z', startedAt: undefined });
    usePassStore.getState().resume();
    expect(usePassStore.getState().phase).toBe('form');
    expect(open).not.toHaveBeenCalled();
  });

  it('свіжа незавершена оплата лишається «чекаємо», доки замовлення серед незавершених', async () => {
    vi.spyOn(getService('checkout'), 'open').mockResolvedValue(ok([{ id: 'ord-w', clientId: 'pass-w', status: 'pending' } as never]));
    usePassStore.setState({ phase: 'pending', clientId: 'pass-w', startedAt: Date.now() - 60_000 });
    usePassStore.getState().resume();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(usePassStore.getState().phase).toBe('pending');
  });
});

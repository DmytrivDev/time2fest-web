/**
 * Правки власника 2026-12-19: «Чекаємо підтвердження» не вічне («Скасувати», межа часу, «Повернутися до оплати»),
 * і перший клік «Оплатити» на передстартовому сайті (версія ціни збірки старіша за серверну) не губиться.
 */
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteState } from '@/lib/api/hooks/site';
import { fail, ok } from '@/lib/api/result';
import { getService } from '@/lib/api/services';
import { setSimPriceVersion } from '@/lib/api/sim/checkout';
import { useAuthStore } from '@/stores/auth';
import { PASS_WAIT_MAX_MS, usePassStore } from '@/stores/pass';

const T0 = Date.UTC(2026, 11, 28, 18, 0, 0);
type Snap = ReturnType<typeof siteState.getSnapshot>;
const snapWith = (version: number, amount = 700) =>
  ({ status: 'ready', error: null, data: { products: [{ key: 'pass', price: { amount, currency: 'USD' }, priceVersion: version }] } }) as unknown as Snap;

describe('stores/pass — правки 2026-12-19', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    usePassStore.getState().reset();
    useAuthStore.getState().signInGoogle(T0);
  });
  afterEach(() => {
    setSimPriceVersion(1);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('`price-changed` з тією самою сумою: другий `start` сам, з новою версією; «ціну оновлено» не показуємо', async () => {
    const start = vi.spyOn(getService('checkout'), 'start');
    let snap = snapWith(1);
    vi.spyOn(siteState, 'getSnapshot').mockImplementation(() => snap);
    vi.spyOn(siteState, 'refresh').mockImplementation(async () => {
      snap = snapWith(2);
    });
    setSimPriceVersion(2);
    usePassStore.setState({ consent: { age18: true, immediateSupply: true }, priceVersion: 1 });
    usePassStore.getState().pay();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(start).toHaveBeenCalledTimes(2);
    expect(start.mock.calls[1]![0]).toMatchObject({ priceVersion: 2 });
    expect(usePassStore.getState().priceChanged).toBe(false);
    expect(usePassStore.getState().phase).not.toBe('form');
  });

  it('`price-changed` з іншою сумою: форма й «ціну оновлено», без другого `start`', async () => {
    const start = vi.spyOn(getService('checkout'), 'start');
    let snap = snapWith(1);
    vi.spyOn(siteState, 'getSnapshot').mockImplementation(() => snap);
    vi.spyOn(siteState, 'refresh').mockImplementation(async () => {
      snap = snapWith(2, 900);
    });
    setSimPriceVersion(2);
    usePassStore.setState({ consent: { age18: true, immediateSupply: true }, priceVersion: 1 });
    usePassStore.getState().pay();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(start).toHaveBeenCalledTimes(1);
    expect(usePassStore.getState().phase).toBe('form');
    expect(usePassStore.getState().priceChanged).toBe(true);
    expect(usePassStore.getState().priceVersion).toBe(2);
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

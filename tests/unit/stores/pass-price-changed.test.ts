/** AC-50/51: оплата без згод чи версії ціни не починається; `price-changed` → знімок перечитано, нова ціна, без другого `start`. */
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEGAL_TEXT_VERSIONS } from '@/lib/api/contracts/checkout';
import { siteState } from '@/lib/api/hooks/site';
import { fail } from '@/lib/api/result';
import { getService } from '@/lib/api/services';
import { setSimPriceVersion } from '@/lib/api/sim/checkout';
import { useAuthStore } from '@/stores/auth';
import { usePassStore } from '@/stores/pass';

const T0 = Date.UTC(2026, 11, 28, 18, 0, 0);
const CONSENT = { age18: true as const, immediateSupply: true as const, textVersion: LEGAL_TEXT_VERSIONS.at(-1)! };

describe('stores/pass — згоди й версія ціни', () => {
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

  it('остання редакція текстів — 2026-12-03', () => {
    expect(LEGAL_TEXT_VERSIONS.at(-1)).toBe('2026-12-03');
  });

  it('без галочок чи без версії ціни `pay` нічого не починає (запасного значення немає)', () => {
    const start = vi.spyOn(getService('checkout'), 'start');
    usePassStore.getState().pay();
    usePassStore.getState().setConsent({ age18: true });
    usePassStore.getState().setPriceVersion(1);
    usePassStore.getState().pay();
    usePassStore.getState().setConsent({ age18: false, immediateSupply: true });
    usePassStore.getState().pay();
    usePassStore.getState().setConsent({ age18: true });
    usePassStore.getState().setPriceVersion(undefined);
    usePassStore.getState().pay();
    expect(start).not.toHaveBeenCalled();
    expect(usePassStore.getState().phase).toBe('form');
    expect(usePassStore.getState().clientId).toBeUndefined();
  });

  it('обидві галочки + версія: `start` іде зі згодою й `textVersion` останньої редакції', () => {
    const start = vi.spyOn(getService('checkout'), 'start');
    usePassStore.getState().setConsent({ age18: true, immediateSupply: true });
    usePassStore.getState().setPriceVersion(1);
    usePassStore.getState().pay();
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0]![0]).toMatchObject({ priceVersion: 1, consent: CONSENT });
  });

  it('`price-changed`: форма без замовлення, знімок перечитано, другого `start` немає', async () => {
    const start = vi.spyOn(getService('checkout'), 'start');
    const refresh = vi.spyOn(siteState, 'refresh').mockResolvedValue();
    setSimPriceVersion(2);
    usePassStore.setState({ consent: { age18: true, immediateSupply: true }, priceVersion: 1 });
    usePassStore.getState().pay();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(start).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    const st = usePassStore.getState();
    expect(st.phase).toBe('form');
    expect(st.priceChanged).toBe(true);
    expect(st.clientId).toBeUndefined();
    expect(st.starting).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('помилка іншої причини не вмикає «ціну оновлено»', async () => {
    vi.spyOn(getService('checkout'), 'start').mockResolvedValue(fail('unavailable'));
    usePassStore.setState({ consent: { age18: true, immediateSupply: true }, priceVersion: 1 });
    usePassStore.getState().pay();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(usePassStore.getState().priceChanged).toBe(false);
    expect(usePassStore.getState().phase).toBe('startFailed');
  });
});

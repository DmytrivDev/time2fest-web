/** SPEC-19 AC-24, AC-23 (клієнт): старт оплати без email; `sign-in-required` вертає картку до входу без помилки оплати. */
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEGAL_TEXT_VERSIONS } from '@/lib/api/contracts/checkout';
import { fail } from '@/lib/api/result';
import { getService, setServicesForTest } from '@/lib/api/services';
import { PAY_ROUNDTRIP_MS } from '@/lib/offers/paySim';
import { useAuthStore } from '@/stores/auth';
import { usePassStore } from '@/stores/pass';
import { useTestControls } from '@/stores/testControls';

const CONSENT = { age18: true as const, immediateSupply: true as const, textVersion: LEGAL_TEXT_VERSIONS.at(-1)! };

beforeEach(() => {
  vi.useFakeTimers();
  useAuthStore.setState({ user: null, accounts: [], code: null, devicePass: null, sends: [], passes: {} });
  usePassStore.getState().reset();
  useTestControls.getState().setPayResult('success');
});
afterEach(() => vi.useRealTimers());

describe('сховище пасу: купівля лише після входу', () => {
  it('у стані немає полів гостьової пошти', () => {
    const st = usePassStore.getState() as unknown as Record<string, unknown>;
    for (const k of ['email', 'emailIssue', 'paidEmail', 'setEmail', 'submitEmail']) expect(st).not.toHaveProperty(k);
  });

  it('`pay()` не шле email у `start`', async () => {
    useAuthStore.getState().signInVerified('olena@example.com', Date.now());
    const start = vi.spyOn(getService('checkout'), 'start');
    usePassStore.getState().pay({ consent: CONSENT, priceVersion: 1 });
    await act(async () => undefined);
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0]![0]).not.toHaveProperty('email');
    act(() => vi.advanceTimersByTime(PAY_ROUNDTRIP_MS));
    expect(usePassStore.getState().phase).toBe('success');
  });

  it('`sign-in-required`: фаза «form», без `startFailed` і без помилки; замовлення скинуте (AC-24)', async () => {
    const restore = setServicesForTest({ checkout: { ...getService('checkout'), start: async () => fail('unauthorized', { reason: 'sign-in-required' }) } });
    useAuthStore.getState().signInVerified('olena@example.com', Date.now());
    usePassStore.getState().pay({ consent: CONSENT, priceVersion: 1 });
    await act(async () => undefined);
    const st = usePassStore.getState();
    expect(st.phase).toBe('form');
    expect(st.startError).toBeNull();
    expect(st.clientId).toBeUndefined();
    expect(st.starting).toBe(false);
    restore();
  });

  it('гість без сесії (sim): старт відмовлено, картка лишається формою входу', async () => {
    usePassStore.getState().pay({ consent: CONSENT, priceVersion: 1 });
    await act(async () => undefined);
    expect(usePassStore.getState().phase).toBe('form');
    expect(usePassStore.getState().startError).toBeNull();
  });
});

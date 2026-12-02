/** SPEC-17 AC-3: the shared checkout suite on the sim adapter. */
import { afterEach, beforeEach, vi } from 'vitest';
import { createSimCheckout, resetSimCheckout } from '@/lib/api/sim/checkout';
import { PAY_ROUNDTRIP_MS, SIM_PASS_PRICE_VERSION } from '@/lib/offers/paySim';
import { useAuthStore } from '@/stores/auth';
import { useTestControls } from '@/stores/testControls';
import { describeDomain, type CheckoutSuiteCtx } from '../../contract/checkout.suite';

beforeEach(() => {
  vi.useFakeTimers();
  resetSimCheckout();
  useAuthStore.setState({ user: null, accounts: [], code: null, devicePass: null, sends: [], passes: {} });
  useTestControls.getState().setPayResult('success');
});
afterEach(() => {
  resetSimCheckout();
  vi.useRealTimers();
});

const ctx: CheckoutSuiteCtx = {
  priceVersion: () => SIM_PASS_PRICE_VERSION,
  async pay() {
    vi.advanceTimersByTime(PAY_ROUNDTRIP_MS);
  },
  isolatesSubjects: false, // the sim keeps one device
  async signIn() {
    useAuthStore.getState().signInVerified(`buyer-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@example.com`, Date.now());
  },
};

describeDomain('checkout (sim)', () => createSimCheckout(), ctx);

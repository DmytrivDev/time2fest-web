/** Шов E4: один процес оплати для пасу й тосту (`lib/api/sim/checkout`) і стрічка тостів (`lib/api/sim/toasts`). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Order } from '@/lib/api/contracts/checkout';
import { confirmDueOrders, createSimCheckout, reloadSimCheckoutForTest, resetSimCheckout, resumeOpenOrders, setCheckoutClock, setSimPriceVersion } from '@/lib/api/sim/checkout';
import { useChatFeed } from '@/lib/chat-sim/store';
import { PAY_ROUNDTRIP_MS, PENDING_CONFIRM_MS } from '@/lib/offers/paySim';
import { useAuthStore } from '@/stores/auth';
import { PAY } from './checkout-req';
import { useGuestStore } from '@/stores/guest';
import { useTestControls } from '@/stores/testControls';
import { useToastStore } from '@/stores/toast';

const T0 = Date.UTC(2026, 11, 31, 20, 0, 0);
const svc = createSimCheckout();
let seen: Order[] = [];
let off: () => void = () => undefined;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  resetSimCheckout();
  setCheckoutClock(() => Date.now());
  useAuthStore.setState({ user: null, accounts: [], code: null, devicePass: null, sends: [], passes: {} });
  useGuestStore.setState({ nick: 'Олена', flagCode: 'UA' });
  useToastStore.setState({ said: [] });
  useChatFeed.getState().reset();
  useTestControls.getState().setPayResult('success');
  seen = [];
  off = svc.subscribe((o) => seen.push(o));
});
afterEach(() => {
  off();
  useTestControls.getState().setPayResult('success');
  vi.useRealTimers();
});

describe('процес оплати (sim)', () => {
  it('без входу — `unauthorized/sign-in-required`, замовлення немає (SPEC-19, AC-22)', async () => {
    expect(await svc.start({ product: { kind: 'pass' }, ...PAY, returnPath: '/pass/', clientId: 'g1' })).toEqual({ ok: false, error: { code: 'unauthorized', reason: 'sign-in-required' } });
    expect((await svc.open()).ok && (await svc.open())).toMatchObject({ value: [] });
  });

  it('пас того, хто увійшов: open → оплачено; пошта замовлення — з акаунта, пас на акаунті', async () => {
    useAuthStore.getState().signInVerified(' Olena@Example.com ', T0);
    const res = await svc.start({ product: { kind: 'pass' }, ...PAY, returnPath: '/pass/', clientId: 'c1' });
    expect(res.ok && res.value.order).toMatchObject({ status: 'open', clientId: 'c1', email: 'olena@example.com' });
    vi.advanceTimersByTime(PAY_ROUNDTRIP_MS);
    expect(seen.at(-1)?.status).toBe('paid');
    expect(useAuthStore.getState().user?.email).toBe('olena@example.com');
    expect(useAuthStore.getState().passes['olena@example.com']).toBe(T0 + PAY_ROUNDTRIP_MS);
  });

  it('повернення з Creem: тестові замовлення demo-* для сторінки повернення', async () => {
    expect(await svc.status('demo-expired')).toMatchObject({ ok: true, value: { status: 'expired', product: { kind: 'pass' } } });
    expect(await svc.status('demo-refunded')).toMatchObject({ ok: true, value: { status: 'refunded', product: { kind: 'pass' } } });
    expect(await svc.status('nope')).toEqual({ ok: false, error: { code: 'not_found' } });
  });

  it('той самий clientId — те саме замовлення; пошта з пасом — conflict pass-owned', async () => {
    useAuthStore.getState().signInVerified('a@b.co', T0);
    const a = await svc.start({ product: { kind: 'pass' }, ...PAY, returnPath: '/', clientId: 'same' });
    const b = await svc.start({ product: { kind: 'pass' }, ...PAY, returnPath: '/', clientId: 'same' });
    expect(a.ok && b.ok && a.value.order.id === b.value.order.id).toBe(true);
    useAuthStore.setState({ passes: { 'x@y.co': 1 } });
    useAuthStore.getState().signInVerified('x@y.co', T0);
    expect(await svc.start({ product: { kind: 'pass' }, ...PAY, returnPath: '/', clientId: 'c2' })).toEqual({ ok: false, error: { code: 'conflict', reason: 'pass-owned' } });
  });

  it('«чекаємо підтвердження» → оплачено через PENDING_CONFIRM_MS часу сайту; відмова — declined без результату', async () => {
    useTestControls.getState().setPayResult('pending');
    useAuthStore.getState().signInVerified('olena@example.com', T0);
    await svc.start({ product: { kind: 'pass' }, ...PAY, returnPath: '/', clientId: 'p' });
    vi.advanceTimersByTime(PAY_ROUNDTRIP_MS);
    expect(seen.at(-1)).toMatchObject({ status: 'pending', pendingSince: T0 + PAY_ROUNDTRIP_MS });
    expect(confirmDueOrders(T0 + PAY_ROUNDTRIP_MS + PENDING_CONFIRM_MS - 1)).toEqual([]);
    confirmDueOrders(T0 + PAY_ROUNDTRIP_MS + PENDING_CONFIRM_MS);
    expect(seen.at(-1)?.status).toBe('paid');
    useTestControls.getState().setPayResult('declined');
    useAuthStore.setState({ user: null, passes: {} });
    useAuthStore.getState().signInVerified('d@b.co', T0);
    await svc.start({ product: { kind: 'pass' }, ...PAY, returnPath: '/', clientId: 'd' });
    vi.advanceTimersByTime(PAY_ROUNDTRIP_MS);
    expect(seen.at(-1)?.status).toBe('declined');
  });



  it('скасування до результату — cancelled, результату немає; перерваний перехід продовжується після перезавантаження', async () => {
    useAuthStore.getState().signInVerified('x@b.co', T0);
    const res = await svc.start({ product: { kind: 'pass' }, ...PAY, returnPath: '/', clientId: 'x' });
    await svc.cancel(res.ok ? res.value.order.id : '');
    vi.advanceTimersByTime(PAY_ROUNDTRIP_MS);
    expect(seen.at(-1)?.status).toBe('cancelled');

    await svc.start({ product: { kind: 'pass' }, ...PAY, returnPath: '/', clientId: 'y' });
    reloadSimCheckoutForTest();
    expect((await svc.open()).ok && (await svc.open())).toMatchObject({ value: [{ clientId: 'y', status: 'open' }] });
    resumeOpenOrders();
    vi.advanceTimersByTime(PAY_ROUNDTRIP_MS);
    expect(seen.at(-1)).toMatchObject({ clientId: 'y', status: 'paid' });
  });
});

describe('процес оплати (sim): ті самі стани й причини, що в сервера (SPEC-17 AC-2)', () => {
  beforeEach(() => useAuthStore.getState().signInVerified('a@b.co', T0));
  const start = (over: Record<string, unknown> = {}) =>
    svc.start({ product: { kind: 'pass' }, ...PAY, returnPath: '/', clientId: 'k', ...over } as never);

  it('consent: без галочок, не true або з чужою редакцією — validation', async () => {
    for (const consent of [undefined, { age18: false, immediateSupply: true, textVersion: PAY.consent.textVersion }, { age18: true, immediateSupply: true, textVersion: '1999-01-01' }]) {
      expect(await start({ consent })).toMatchObject({ ok: false, error: { code: 'validation' } });
    }
  });

  it('priceVersion: інша версія — conflict price-changed, замовлення немає', async () => {
    expect(await start({ priceVersion: 2 })).toEqual({ ok: false, error: { code: 'conflict', reason: 'price-changed' } });
    expect((await svc.open()).ok && (await svc.open())).toMatchObject({ value: [] });
    setSimPriceVersion(2);
    expect(await start({ priceVersion: 2 })).toMatchObject({ ok: true, value: { order: { priceVersion: 2, price: { amount: 700, currency: 'USD' } } } });
  });

  it('cancel: оплачене й повернене — conflict already-paid; dev.refund → refunded', async () => {
    await start();
    vi.advanceTimersByTime(PAY_ROUNDTRIP_MS);
    expect(await svc.cancel('ord-k')).toEqual({ ok: false, error: { code: 'conflict', reason: 'already-paid' } });
    svc.dev!.refund('k');
    expect(seen.at(-1)?.status).toBe('refunded');
    expect(await svc.cancel('ord-k')).toEqual({ ok: false, error: { code: 'conflict', reason: 'already-paid' } });
  });
});

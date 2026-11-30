// @vitest-environment jsdom
/** SPEC-17 AC-55 (W48): оплата пасу гостем на передстартовій збірці — шов `noApi`, посилання, опитування замовлення. */
import { renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHttpCheckout } from '@/lib/api/http/checkout';
import type { ProfileFetch } from '@/lib/api/http/profile';
import { authActions, authSession, currentSession, hasPassNow, refreshDeviceSession } from '@/lib/prelaunch/noApi/auth';
import { PASS_SIGN_IN as FULL_SIGN_IN, usePassBuyLinks as useFullLinks } from '@/lib/pass/buyLinks';
import { PAY } from '../api/checkout-req';

const GUEST = { user: null, guestId: 'g1', hasPass: false, passOn: null, passSince: null, devicePass: null, code: null };
const WITH_PASS = { ...GUEST, hasPass: true, passOn: 'device', passSince: 5, devicePass: { email: 'a@b.co', since: 5 } };
const ORDER = { id: 'o1', clientId: 'c1', product: { kind: 'pass' }, status: 'pending', createdAt: 1, updatedAt: 2 };

afterEach(() => {
  authSession.reset();
  vi.unstubAllGlobals();
});

describe('prelaunch pass seam', () => {
  it('reads the device session without a guest being created (GET only, cookies included)', async () => {
    const f = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, value: GUEST }) }));
    vi.stubGlobal('fetch', f);
    await refreshDeviceSession();
    expect(f).toHaveBeenCalledTimes(1);
    expect(f).toHaveBeenCalledWith('/api/auth/get-session', { method: 'GET', credentials: 'include' });
    expect(currentSession()?.guestId).toBe('g1');
    expect(hasPassNow()).toBe(false);
  });

  it('a purchased device pass makes hasPass true after the refresh', async () => {
    const f = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, value: WITH_PASS }) }));
    vi.stubGlobal('fetch', f);
    await refreshDeviceSession();
    expect(hasPassNow()).toBe(true);
  });

  it('a server that is down leaves no session (pass shown as not owned)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503, json: async () => ({ ok: false, error: { code: 'unavailable' } }) })));
    await refreshDeviceSession();
    expect(currentSession()).toBeNull();
    expect(hasPassNow()).toBe(false);
  });

  it('sign-in actions are unavailable', async () => {
    expect((await authActions.requestCode('a@b.co', 'signin')).ok).toBe(false);
    expect((await authActions.google({ returnPath: '/pass/' })).ok).toBe(false);
    expect(FULL_SIGN_IN).toBe(true);
  });

  it('links follow the page language and hide the pages the build does not have', async () => {
    // Збірка для домену: англійська — без префікса мови (`IS_PRELAUNCH_BUILD` читається під час імпорту).
    vi.stubEnv('NEXT_PUBLIC_PRELAUNCH', '1');
    vi.resetModules();
    const { PASS_SIGN_IN, passReturnPath, usePassBuyLinks } = await import('@/lib/prelaunch/noApi/passBuyLinks');
    expect(PASS_SIGN_IN).toBe(false);
    const wrap = (locale: string) =>
      function Wrap({ children }: { children: ReactNode }) {
        return (
          <NextIntlClientProvider locale={locale} messages={{}}>
            {children}
          </NextIntlClientProvider>
        );
      };
    const en = renderHook(() => usePassBuyLinks(), { wrapper: wrap('en') }).result.current;
    const uk = renderHook(() => usePassBuyLinks(), { wrapper: wrap('uk') }).result.current;
    expect(en).toMatchObject({ home: '/', pass: '/pass/', terms: '/terms/', refunds: '/refunds/', help: null, passport: null });
    expect(uk).toMatchObject({ home: '/uk/', pass: '/uk/pass/', terms: '/uk/terms/', refunds: '/uk/refunds/' });
    expect(renderHook(() => useFullLinks()).result.current).toMatchObject({ terms: '/rules/', refunds: '/payments/', help: '/help/' });
    window.history.pushState({}, '', '/uk/pass/');
    expect(passReturnPath()).toBe('/uk/pass/');
    vi.unstubAllEnvs();
  });
});

describe('checkout adapter polling (pollOpen)', () => {
  it('a guest order that leaves the open list is re-read and announced as paid', async () => {
    const calls: string[] = [];
    let lists = 0;
    const f = vi.fn(async (url: string) => {
      calls.push(url);
      const value =
        url === '/api/checkout'
          ? { order: ORDER, checkoutUrl: 'https://creem.example/pay' }
          : url === '/api/me/orders?open=1'
            ? lists++ === 0
              ? [ORDER]
              : []
            : { ...ORDER, status: 'paid' };
      return { ok: true, status: 200, json: async () => ({ ok: true, value }) };
    }) as unknown as ProfileFetch;
    const svc = createHttpCheckout({ fetch: f, pollOpen: true, pollMs: 5 });
    const seen: string[] = [];
    const off = svc.subscribe((o) => seen.push(o.status));
    await svc.start({ product: { kind: 'pass' }, returnPath: '/pass/', clientId: 'c1', ...PAY });
    await vi.waitFor(() => expect(seen).toContain('paid'));
    expect(calls).toContain('/api/orders/o1');
    off();
  });

  it('without pollOpen nothing is polled', async () => {
    const f = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, value: { order: ORDER, checkoutUrl: 'https://creem.example/pay' } }) })) as unknown as ProfileFetch;
    const svc = createHttpCheckout({ fetch: f, pollMs: 5 });
    svc.subscribe(() => {});
    await svc.start({ product: { kind: 'pass' }, returnPath: '/pass/', clientId: 'c1', ...PAY });
    await new Promise((r) => setTimeout(r, 30));
    expect(f).toHaveBeenCalledTimes(1);
  });
});

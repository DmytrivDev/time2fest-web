/** SPEC-19 AC-29/AC-31: друга смуга «Налаштуй акаунт» під «Оплату підтверджено» (accountNotice:'setup'). */
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReturnNotice } from '@/components/checkout/ReturnNotice';
import { OverlayManager } from '@/components/shell/OverlayManager';
import { LiveAnnouncer } from '@/components/primitives/a11y/LiveAnnouncer';
import { takeWelcome } from '@/lib/auth/returnTo';
import messages from '@/messages/uk.json';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/pass/' }));

let accountNotice: 'setup' | undefined;
vi.mock('@/lib/api/hooks/checkout', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/hooks/checkout')>()),
  useOrderReturn: () => ({
    state: { kind: 'paid', order: { id: 'o1', ...(accountNotice ? { accountNotice } : {}) } },
    retry: () => undefined,
  }),
}));

function renderNotice() {
  return render(
    <NextIntlClientProvider locale="uk" messages={messages}>
      <LiveAnnouncer>
        <OverlayManager>
          <ReturnNotice profileStep="page" />
        </OverlayManager>
      </LiveAnnouncer>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  push.mockClear();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/pass/?order=o1');
});
afterEach(() => window.history.replaceState(null, '', '/'));

describe('смуга «Налаштуй акаунт»', () => {
  it('setup: дві смуги, дія відкриває /signup/ з кроком профілю, дія досяжна з клавіатури', async () => {
    accountNotice = 'setup';
    renderNotice();
    expect(document.querySelector('[data-return-notice="order-paid"]')).not.toBeNull();
    expect(document.querySelector('[data-return-notice="account-setup"]')).not.toBeNull();
    const action = screen.getByRole('button', { name: 'Налаштувати' });
    await userEvent.tab();
    action.focus();
    expect(action).toHaveFocus();
    fireEvent.click(action);
    expect(push).toHaveBeenCalledTimes(1);
    expect(String(push.mock.calls[0]?.[0])).toContain('signup');
    expect(takeWelcome()).toBe(true);
  });

  it('без accountNotice (нік є) — лише «Оплату підтверджено»', () => {
    accountNotice = undefined;
    renderNotice();
    expect(document.querySelector('[data-return-notice="order-paid"]')).not.toBeNull();
    expect(document.querySelector('[data-return-notice="account-setup"]')).toBeNull();
  });

  it('закрита смуга не повертається для цього замовлення', () => {
    accountNotice = 'setup';
    const first = renderNotice();
    const strip = document.querySelector('[data-return-notice="account-setup"]') as HTMLElement;
    fireEvent.click(strip.querySelector('button[aria-label]') as HTMLElement);
    expect(document.querySelector('[data-return-notice="account-setup"]')).toBeNull();
    first.unmount();
    window.history.replaceState(null, '', '/pass/?order=o1');
    renderNotice();
    expect(document.querySelector('[data-return-notice="account-setup"]')).toBeNull();
  });
});

describe('смуга відписки від листів-нагадувань (AC-62)', () => {
  it('?unsubscribed=reminders — смуга з текстом, параметр прибрано з адреси; закривається', () => {
    window.history.replaceState(null, '', '/account/?unsubscribed=reminders');
    renderNotice();
    expect(document.querySelector('[data-return-notice="unsubscribed-reminders"]')).not.toBeNull();
    expect(screen.getByText(messages.account.unsubscribed.reminders)).toBeTruthy();
    expect(window.location.search).toBe('');
    fireEvent.click(screen.getByRole('button', { name: messages.common.close }));
    expect(document.querySelector('[data-return-notice="unsubscribed-reminders"]')).toBeNull();
  });

  it('інше значення параметра — смуги немає', () => {
    window.history.replaceState(null, '', '/account/?unsubscribed=other');
    renderNotice();
    expect(document.querySelector('[data-return-notice="unsubscribed-reminders"]')).toBeNull();
  });
});

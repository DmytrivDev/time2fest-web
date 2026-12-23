/**
 * Пакет 4.21 (рішення власника 2026-12-04): форма звернення на «Допомозі» — пошта, тема зі списку, текст; перевірка
 * полів до надсилання; тексти є кожною мовою збірки (без «MISSING_MESSAGE»).
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HELP_MIN_FILL_MS, HELP_TOPICS, HelpContactForm } from '@/components/prelaunch/HelpContactForm';
import type { Locale } from '@/i18n/locales';
import { prelaunchMessages } from '@/lib/prelaunch/messages';

let sessionUser: { email: string } | null = null;
vi.mock('@/lib/api/hooks/auth', () => ({ useSession: () => ({ session: sessionUser ? { user: sessionUser } : null }) }));

let errors: string[] = [];
beforeEach(() => {
  errors = [];
  sessionUser = null;
});
afterEach(() => vi.restoreAllMocks());

function renderForm(locale: Locale) {
  return render(
    <NextIntlClientProvider locale={locale} messages={prelaunchMessages(locale) as never} onError={(e) => errors.push(String(e))}>
      <HelpContactForm supportEmail="support@time2fest.com" privacyHref="/privacy/" />
    </NextIntlClientProvider>,
  );
}

describe('Форма «Допомоги» (пакет 4.21)', () => {
  it.each(['uk', 'en', 'es', 'fr'] as const)('усі тексти є мовою %s', (locale) => {
    const { container } = renderForm(locale);
    expect(container.querySelector('[data-help-form]')).not.toBeNull();
    expect(container.querySelectorAll('[data-help-form] button[aria-pressed]')).toHaveLength(HELP_TOPICS.length);
    // `next/link` у тестах без `trailingSlash` знімає кінцеву скісну — збірка її лишає (SPEC-22b).
    expect(container.querySelector('a[href^="/privacy"]')).not.toBeNull();
    expect(errors.filter((e) => e.includes('MISSING_MESSAGE'))).toEqual([]);
  });

  it('тема — одна з шести (типово «Новорічний пас і оплата»); погана пошта й короткий текст — помилки, нічого не надсилається', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    renderForm('uk');
    expect(screen.getByRole('button', { name: 'Новорічний пас і оплата' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Трансляції й чат' }));
    expect(screen.getByRole('button', { name: 'Трансляції й чат' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Новорічний пас і оплата' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.change(screen.getByLabelText('Твоя пошта'), { target: { value: 'not-an-email' } });
    fireEvent.change(screen.getByLabelText('Повідомлення'), { target: { value: 'коротко' } });
    fireEvent.click(screen.getByRole('button', { name: 'Надіслати' }));
    expect(screen.getByText('Перевір адресу пошти')).toBeInTheDocument();
    expect(screen.getByText('Напиши трохи більше — щонайменше 10 знаків')).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('людина увійшла: пошта облікового запису текстом; «Змінити пошту» робить поле редагованим', () => {
    sessionUser = { email: 'me@example.com' };
    const { container } = renderForm('uk');
    expect(container.querySelector('[data-help-email="account"]')?.textContent).toContain('me@example.com');
    expect(screen.queryByLabelText('Твоя пошта')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Змінити пошту' }));
    expect(screen.getByLabelText('Твоя пошта')).toHaveValue('me@example.com');
    expect(container.querySelector('[data-help-email="account"]')).toBeNull();
  });
  it('пакет 5.21: без Turnstile — у запиті поле-пастка `website` і час заповнення `elapsedMs` (не менше мінімуму)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"ok":true}', { status: 200 }));
    const { container } = renderForm('en');
    expect(container.querySelector('[data-turnstile], .cf-turnstile')).toBeNull();
    const trap = container.querySelector('input[name="website"]') as HTMLInputElement;
    expect(trap).not.toBeNull();
    expect(trap.tabIndex).toBe(-1);
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'me@example.com' } });
    fireEvent.change(container.querySelector('textarea') as HTMLTextAreaElement, { target: { value: 'A real question about the pass.' } });
    fireEvent.submit(container.querySelector('form') as HTMLFormElement);
    await vi.advanceTimersByTimeAsync(HELP_MIN_FILL_MS + 50);
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    const body = JSON.parse(String((fetchSpy.mock.calls[0]![1] as RequestInit).body));
    expect(body.website).toBe('');
    expect(body.elapsedMs).toBeGreaterThanOrEqual(HELP_MIN_FILL_MS);
    expect(body).not.toHaveProperty('turnstileToken');
    vi.useRealTimers();
  });
});

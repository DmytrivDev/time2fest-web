/**
 * Пакет 4.21 (рішення власника 2026-12-04): форма звернення на «Допомозі» — пошта, тема зі списку, текст; перевірка
 * полів до надсилання; тексти є кожною мовою збірки (без «MISSING_MESSAGE»).
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HELP_TOPICS, HelpContactForm } from '@/components/prelaunch/HelpContactForm';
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
    expect(container.querySelector('a[href="/privacy/"]')).not.toBeNull();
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
});

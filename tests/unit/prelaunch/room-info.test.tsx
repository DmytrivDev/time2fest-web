/**
 * Передстарт 2.6 (рішення власника 2026-12-02 п. 4): «Як працює кімната» — сторінка-пояснення з макетом кімнати
 * перегляду з наявних частин кімнати. Перевіряємо: макет є (два вікна зі смугою й сценою відліку на місці плеєра, рядок
 * кімнати, чат з прапором і ім’ям), «Поділитися» є й відкриває вікно поширення, «Додати трансляцію», «⋯» і «Режиму
 * вечірки» немає, YouTube-плеєра немає; усі тексти є кожною мовою збірки (без «MISSING_MESSAGE»); адреса — у списку
 * дозволених сторінок, метадані — відкриті.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomInfoPage } from '@/components/prelaunch/RoomInfoPage';
import type { Locale } from '@/i18n/locales';
import { ENABLED_ROUTES } from '@/lib/prelaunch/pages.mjs';
import { prelaunchMessages } from '@/lib/prelaunch/messages';
import { PAGE_PATHS } from '@/lib/prelaunch/seo';
import { siteData } from '@/lib/prelaunch/siteData';

vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  usePathname: () => '/uk/room/',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
}));

// Повна сторінка (шапка, меню, підвал) у jsdom рендериться довго.
vi.setConfig({ testTimeout: 60_000 });

let errors: string[] = [];
beforeEach(() => {
  errors = [];
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    errors.push(args.map(String).join(' '));
  });
});
afterEach(() => vi.restoreAllMocks());

function renderPage(locale: Locale) {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={prelaunchMessages(locale) as never}
      onError={(e) => errors.push(String(e))}
    >
      <RoomInfoPage site={siteData(locale)} />
    </NextIntlClientProvider>,
  );
}

describe('«Як працює кімната» (передстарт 2.6)', () => {
  it('адреса /room/ — відкрита сторінка передстарту', () => {
    expect(ENABLED_ROUTES).toContain('/room/');
    expect(PAGE_PATHS.room).toBe('/room/');
  });

  it('макет кімнати: чотири вікна (Сідней, Дубай, Лондон, Нью-Йорк — пакет 4.18), рядок кімнати, чат; «Поділитися» є, «Додати трансляцію», «⋯» і «Режиму вечірки» немає', async () => {
    const { container } = renderPage('uk');
    await act(async () => undefined);

    expect(screen.getByRole('heading', { level: 1, name: 'Як працює кімната' })).toBeInTheDocument();
    // Один h1 на сторінці: назва рядка кімнати в макеті — не заголовок.
    expect(container.querySelectorAll('h1')).toHaveLength(1);

    const mock = container.querySelector('[data-block="room-mock"]') as HTMLElement;
    expect(mock).not.toBeNull();
    // Вікна — наявні вікна кімнати: смуга з назвою, на місці плеєра — сцена відліку, YouTube немає.
    expect(mock.querySelectorAll('[data-room-window]')).toHaveLength(4);
    expect(mock.querySelectorAll('[data-scene]').length).toBeGreaterThanOrEqual(4);
    for (const city of ['Сідней', 'Дубай', 'Лондон', 'Нью-Йорк']) expect(within(mock).getAllByText(new RegExp(city)).length).toBeGreaterThan(0);
    expect(mock.querySelector('iframe')).toBeNull();
    expect(within(mock).getByText('Кімната перегляду')).toBeInTheDocument();
    // Вікна й чат — картинка: поза Tab і без дій.
    expect(mock.querySelector('[data-room-grid]')?.hasAttribute('inert')).toBe(true);
    // Чат: прапор і ім’я кожного.
    expect(mock.querySelector('[data-chat]')).not.toBeNull();
    expect(within(mock).getByText('Kenji')).toBeInTheDocument();
    // Стрічка статична: з першого повідомлення, без смуги «Стрічку зупинено» і без прокрутки.
    expect(within(mock).getByText('Liam')).toBeInTheDocument();
    expect(within(mock).getByText(/Greetings from Sydney/)).toBeInTheDocument();
    expect(mock.querySelector('[data-row="paused"]')).toBeNull();
    expect(within(mock).queryByText('Стрічку зупинено — читай у своєму темпі')).toBeNull();
    expect(mock.querySelector('[role="log"]')?.className).toContain('overflow-y-hidden');

    expect(mock.querySelector('[data-action="room-share"]')).not.toBeNull();
    expect(mock.querySelector('[data-action="room-add"]')).toBeNull();
    expect(mock.querySelector('[data-action="room-replace"]')).toBeNull();
    expect(mock.querySelector('[data-action="party-mode"]')).toBeNull();
    expect(within(mock).queryByText('Додати трансляцію')).toBeNull();
    expect(within(mock).queryByRole('button', { name: 'Ще дії' })).toBeNull();
    expect(mock.querySelector('[aria-haspopup="dialog"]')).toBeNull();

    // Пояснення й 4 картки кімнати.
    expect(container.querySelector('[data-block="room-facts"] li')).not.toBeNull();
    expect(container.querySelector('[data-room-howto]')).not.toBeNull();
  });

  it('«Поділитися» відкриває вікно поширення з посиланням на цю сторінку', async () => {
    const { container } = renderPage('uk');
    await act(async () => undefined);
    fireEvent.click(container.querySelector('[data-action="room-share"]') as HTMLElement);
    await act(async () => undefined);
    expect(await screen.findByText('Поділитися кімнатою')).toBeInTheDocument();
    expect(document.querySelector('[data-window="O-SHARE"]')).not.toBeNull();
  });

  it.each(['uk', 'en', 'es', 'fr'] as const)('усі тексти є мовою %s', async (locale) => {
    renderPage(locale);
    await act(async () => undefined);
    expect(errors.filter((e) => /MISSING_MESSAGE|FORMATTING_ERROR/.test(e))).toEqual([]);
  });
});

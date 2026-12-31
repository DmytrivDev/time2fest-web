// @vitest-environment jsdom
/**
 * Головна передстартового сайту, блок «Більше від свята — за $7» (рішення власника 2026-12-02, варіант А): дві кнопки —
 * «Оформити пас» (картка оформлення `/pass/` прямо в блоці: вхід у картці) і «Докладніше про пас»; без «продаж згодом»;
 * дрібний текст називає Creem продавцем (Merchant of Record), як «Ціни».
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
import uk from '@/messages/uk.json';
import { localeMessages } from '@/lib/prelaunch/messageSet.mjs';
import { TimeProvider } from '@/lib/time/TimeProvider';
import { PassBlock } from '@/components/prefest/PassBlock';
import { useAuthStore } from '@/stores/auth';
import { usePassStore } from '@/stores/pass';
import { grantTestPass } from '@/tests/unit/_support/pass';

// Передстартова збірка підміняє `@/lib/pass/buyLinks` (`resolveAlias`): тут так само.
vi.mock('@/lib/pass/buyLinks', async () => await import('@/lib/prelaunch/noApi/passBuyLinks'));
const authWindow = vi.hoisted(() => ({ opened: vi.fn() }));
vi.mock('@/components/auth/AuthWindow', () => ({ useOpenAuthWindow: () => authWindow.opened }));
// Мовне дерево: блок отримує `site` (адреси сторінок мовою сторінки).
vi.mock('@/components/prefest/PrefestContext', () => ({
  usePrefest: () => ({ site: { locale: 'uk', href: (p: string) => `/uk${p}` } }),
}));

const files = { uk, en, es, fr } as never;

function renderBlock(locale: 'uk' | 'en' | 'es' | 'fr' = 'uk') {
  return render(
    <NextIntlClientProvider locale={locale} messages={localeMessages(locale, files) as never}>
      <TimeProvider override={{ at: '2026-12-03T12:00:00Z', frozen: true }}>
        <PassBlock />
      </TimeProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  useAuthStore.setState({ user: null, accounts: [], code: null, devicePass: null, sends: [], passes: {} });
  usePassStore.getState().reset();
});

describe('блок паса на головній передстартового сайту', () => {
  it('дві кнопки: «Оформити пас» і «Докладніше про пас» (на сторінку паса); без «продаж згодом»', () => {
    renderBlock();
    const block = screen.getByRole('region', { name: 'Більше від свята — за $7' });
    expect(within(block).getByRole('button', { name: 'Оформити пас' })).toBeInTheDocument();
    expect(within(block).getByRole('link', { name: 'Докладніше про пас' })).toHaveAttribute('href', expect.stringMatching(/^\/uk\/pass\/?$/));
    expect(block.textContent).not.toMatch(/згодом/);
    expect(block.textContent).toContain('Пас продає Creem — наш офіційний продавець (merchant of record)');
    expect(block.textContent).not.toMatch(/реселер/);
  });

  it('у кого пас уже є, той блока не бачить (власник 31.12.2026)', () => {
    grantTestPass();
    const { container } = renderBlock();
    expect(container).toBeEmptyDOMElement();
  });

  it('«Оформити пас» відкриває в блоці картку оформлення сторінки паса — з першого кроку, входу', () => {
    renderBlock();
    const block = screen.getByRole('region', { name: 'Більше від свята — за $7' });
    expect(within(block).queryByRole('textbox', { name: 'Email' })).toBeNull();
    fireEvent.click(within(block).getByRole('button', { name: 'Оформити пас' }));
    const card = within(block).getByRole('region', { name: 'Оформити пас' });
    expect(card).toHaveAttribute('data-block', 'pass-buy');
    expect(card).toHaveFocus();
    expect(within(card).getByRole('button', { name: 'Продовжити з Google' })).toBeInTheDocument();
    expect(within(card).getByRole('textbox', { name: 'Email' })).toBeInTheDocument();
    expect(within(card).queryByRole('checkbox')).toBeNull();
    // Друга кнопка лишається й поруч із карткою.
    expect(within(block).getByRole('link', { name: 'Докладніше про пас' })).toBeInTheDocument();
    expect(authWindow.opened).not.toHaveBeenCalled();
  });

  it('усі мови: без «продаж згодом», Creem — продавець (merchant of record)', () => {
    const soon = { en: /soon/i, es: /próximamente/i, fr: /bientôt/i } as const;
    for (const locale of ['en', 'es', 'fr'] as const) {
      const { container, unmount } = renderBlock(locale);
      expect(container.textContent).not.toMatch(soon[locale]);
      expect(container.textContent).toMatch(/Creem, \S+ (official seller|vendedor oficial|vendeur officiel) \(merchant of record\)/);
      expect(container.querySelectorAll('button')).toHaveLength(1);
      expect(container.querySelector('a[href^="/uk/pass"]')).not.toBeNull();
      unmount();
    }
  });

  it('повернення з Google і Creem, коли картку відкрито на головній, — на сторінку паса тією ж мовою', async () => {
    window.history.pushState({}, '', '/uk/');
    const { passReturnPath } = await import('@/lib/pass/buyLinks');
    expect(passReturnPath()).toBe('/uk/pass/');
  });
});

/**
 * Звичайний «Купити пас» завжди відкриває форму «Собі» (власник 2026-12-27: натиснув «Купити пас», а відкрилась форма подарунка).
 * Режим подарунка лишався в сховищі пристрою від попереднього відкриття. Форма подарунка - лише зі справжніх кнопок подарунка
 * й адрес `?gift` / `#gift`; вибір переживає тільки повернення від Google.
 */
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGiftEntry } from '@/components/gift/GiftHero';
import { openGiftCard } from '@/components/gift/GiftSection';
import { PassBuy } from '@/components/pass/PassBuy';
import { useGetPass, useOpenPassWindow } from '@/components/pass/PassWindow';
import { OverlayManager } from '@/components/shell/OverlayManager';
import { Footer } from '@/components/shell/Footer';
import { Header } from '@/components/shell/Header';
import { MenuBody } from '@/components/shell/Menu';
import { useGetPass as usePrefestGetPass } from '@/lib/prelaunch/noApi/passWindow';
import { PASS_FLOW_STORAGE_KEY, resumePassFlow, usePassStore } from '@/stores/pass';
import { useAuthStore } from '@/stores/auth';
import { renderWithApp } from '../_support/render';

const mode = () => usePassStore.getState().mode;
const saved = () => window.localStorage.getItem(PASS_FLOW_STORAGE_KEY);
/** Перезавантаження сторінки: пам’ять порожня, сховище - як було. */
async function reload() {
  const raw = saved();
  usePassStore.getState().reset();
  if (raw === null) window.localStorage.removeItem(PASS_FLOW_STORAGE_KEY);
  else window.localStorage.setItem(PASS_FLOW_STORAGE_KEY, raw);
  await resumePassFlow();
}

beforeEach(() => {
  useAuthStore.setState({ user: null, accounts: [], code: null, devicePass: null, sends: [], passes: {} });
  usePassStore.getState().reset();
  window.localStorage.removeItem(PASS_FLOW_STORAGE_KEY);
});
beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })));
});
afterEach(() => {
  window.history.replaceState(null, '', '/');
  document.documentElement.removeAttribute('data-pass-gift');
});

describe('режим подарунка не лишається запам’ятованим', () => {
  it('вибрали «У подарунок» і прийшли іншим разом - «Собі»', async () => {
    usePassStore.getState().setMode('gift');
    await reload();
    expect(mode()).toBe('self');
  });

  it('запис, що лишився на пристрої від попередньої версії сайту, - теж «Собі»', async () => {
    window.localStorage.setItem(PASS_FLOW_STORAGE_KEY, JSON.stringify({ state: { phase: 'form', mode: 'gift' }, version: 1 }));
    await resumePassFlow();
    expect(mode()).toBe('self');
  });

  it('вхід Google посеред подарунка: повернулись - «У подарунок», наступного разу - «Собі»', async () => {
    usePassStore.setState({ phase: 'google', mode: 'gift' });
    await reload();
    expect(mode()).toBe('gift');
    await reload();
    expect(mode()).toBe('self');
  });

  it('пішли зі сторінки з вибраним подарунком - наступна картка «Собі»', async () => {
    const { unmount } = renderWithApp(<PassBuy variant="page" />);
    act(() => openGiftCard());
    expect(mode()).toBe('gift');
    unmount();
    await act(async () => new Promise((r) => setTimeout(r, 5)));
    expect(mode()).toBe('self');
  });

  it('оплату подарунка, що триває, звичайна кнопка не скидає', () => {
    usePassStore.setState({ phase: 'pending', mode: 'gift', clientId: 'c1' });
    usePassStore.getState().startSelf();
    expect(usePassStore.getState()).toMatchObject({ phase: 'pending', mode: 'gift', clientId: 'c1' });
  });
});

describe('входи до купівлі', () => {
  function Entry({ use }: { use: () => (e?: never) => void }) {
    const open = use();
    return (
      <button type="button" onClick={() => open()}>
        купити
      </button>
    );
  }
  // Пропозиції, замки, графік, кабінет, кімната, чат, шапка й меню на свято - усі через ці дії.
  it.each([
    ['вікно (шапка й меню під час свята, кабінет, графік)', useOpenPassWindow],
    ['«Оформити пас» (пропозиції, замки, графік, кімната, країна)', useGetPass],
    ['«Оформити пас» до свята', usePrefestGetPass],
  ])('%s - форма «Собі»', (_name, use) => {
    renderWithApp(
      <OverlayManager>
        <Entry use={use as never} />
      </OverlayManager>,
    );
    act(() => usePassStore.getState().setMode('gift'));
    fireEvent.click(screen.getByRole('button', { name: 'купити' }));
    expect(mode()).toBe('self');
  });

  function GiftPage() {
    useGiftEntry();
    return <PassBuy variant="page" />;
  }
  it.each([
    ['шапка', <Header key="h" />, 'header a[href^="/pass"]'],
    ['меню', <MenuBody key="m" onClose={vi.fn()} />, '[data-menu-body] a[href^="/pass"]:not([href*="passport"])'],
    ['підвал', <Footer key="f" cookieLayer={false} />, 'footer a[href^="/pass"]:not([href*="passport"])'],
  ])('%s: сторінку відкрито по подарунок, натиснули «Новорічний пас» - «Собі»', (_name, ui, selector) => {
    window.history.replaceState(null, '', '/pass/?gift');
    const { container } = renderWithApp(
      <>
        {ui}
        <GiftPage />
      </>,
    );
    expect(mode()).toBe('gift');
    const link = container.querySelector(selector)!;
    link.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(link);
    expect(mode()).toBe('self');
    expect(document.documentElement.hasAttribute('data-pass-gift')).toBe(false);
  });

  it('звичайна адреса паса - «Собі», `?gift` і кнопка подарунка - «У подарунок»', () => {
    window.history.replaceState(null, '', '/pass/#buy');
    const { unmount } = renderWithApp(<GiftPage />);
    expect(mode()).toBe('self');
    act(() => openGiftCard());
    expect(mode()).toBe('gift');
    unmount();
    usePassStore.getState().reset();
    window.history.replaceState(null, '', '/pass/?gift');
    renderWithApp(<GiftPage />);
    expect(mode()).toBe('gift');
  });
});

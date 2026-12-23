/** Перший екран подарунка: `/pass/#gift` (реклама) і коротке `/pass/?gift` (власник 2026-12-23); `?gift=<id>` - сертифікат з листа. */
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GiftHero, useGiftEntry } from '@/components/gift/GiftHero';
import { takeGiftParam } from '@/components/gift/GiftReady';
import { usePassStore } from '@/stores/pass';
import uk from '@/messages/uk.json';
import { renderWithApp } from '../_support/render';

const root = document.documentElement;
function Probe() {
  return <i data-gift={String(useGiftEntry())} />;
}
const open = (address: string) => {
  window.history.replaceState(null, '', address);
  const { container } = render(<Probe />);
  return container.querySelector('i')!.getAttribute('data-gift') === 'true';
};
const mark = () => {
  const { container } = renderWithApp(<GiftHero />);
  new Function(container.querySelector('script')!.innerHTML)();
  return root.hasAttribute('data-pass-gift');
};

beforeEach(() => usePassStore.getState().reset());
afterEach(() => {
  root.removeAttribute('data-pass-gift');
  root.removeAttribute('data-gift-hero');
  window.history.replaceState(null, '', '/');
});

describe('адреса першого екрана подарунка', () => {
  it.each(['/pass/#gift', '/pass/?gift', '/pass/?gift=', '/pass/?gift&utm_source=x', '/pass/?utm_source=x#gift'])('%s - екран подарунка й режим «У подарунок»', (address) => {
    expect(open(address)).toBe(true);
    expect(usePassStore.getState().mode).toBe('gift');
    root.removeAttribute('data-pass-gift');
    expect(mark()).toBe(true);
  });

  it.each(['/pass/', '/pass/?utm_source=x', '/pass/?gift=abc123', '/pass/#buy'])('%s - звичайна сторінка паса', (address) => {
    expect(open(address)).toBe(false);
    expect(mark()).toBe(false);
  });

  it('вимкнений власником екран лишається вимкненим і за коротким посиланням', () => {
    root.setAttribute('data-gift-hero', 'off');
    expect(open('/pass/?gift')).toBe(false);
    expect(mark()).toBe(false);
  });

  it('коротке посилання лишається в адресі, номер подарунка з листа - прибирається', () => {
    window.history.replaceState(null, '', '/pass/?gift');
    expect(takeGiftParam()).toBeNull();
    expect(window.location.search).toBe('?gift');
    window.history.replaceState(null, '', '/pass/?gift=abc123');
    expect(takeGiftParam()).toBe('abc123');
    expect(window.location.search).toBe('');
  });

  it('першим іде те, що безплатне для всіх', () => {
    const { container } = renderWithApp(<GiftHero />);
    const items = [...container.querySelectorAll('li')].map((li) => li.textContent);
    expect(items).toHaveLength(4);
    expect(items[0]).toBe(uk.gift.hero.p0 + uk.gift.hero.freeNow);
  });
});

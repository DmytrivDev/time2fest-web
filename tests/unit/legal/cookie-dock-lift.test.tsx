/**
 * Плашка cookies над згорнутим чатом з першого кадру (2026-12-23): `useEarlyDockLift` ставить `html[data-has-chat-dock]`,
 * якщо вікно чату (`[data-chat-dock]`) уже в розмітці, — не чекаючи ефекту `ChatDock` після гідратації сторінки (плашка
 * підскакувала на 56 px, CLS 0.046 на телефоні).
 */
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useEarlyDockLift } from '@/components/legal/CookieLayer';

const html = () => document.documentElement;

afterEach(() => {
  html().removeAttribute('data-has-chat-dock');
  document.body.innerHTML = '';
});

function addDock() {
  const s = document.createElement('section');
  s.setAttribute('data-chat-dock', '');
  document.body.appendChild(s);
}

describe('useEarlyDockLift', () => {
  it('вікно чату вже в розмітці — атрибут стоїть одразу', () => {
    addDock();
    renderHook(() => useEarlyDockLift(true));
    expect(html()).toHaveAttribute('data-has-chat-dock');
  });

  it('чату в розмітці немає — атрибута немає (плашка лишається внизу)', () => {
    renderHook(() => useEarlyDockLift(true));
    expect(html()).not.toHaveAttribute('data-has-chat-dock');
  });

  it('неактивний (плашки немає, десктоп чи альбом) — нічого не чіпає', () => {
    addDock();
    renderHook(() => useEarlyDockLift(false));
    expect(html()).not.toHaveAttribute('data-has-chat-dock');
  });

  it('стає активним пізніше — атрибут з’являється тоді ж', () => {
    addDock();
    const { rerender } = renderHook(({ on }) => useEarlyDockLift(on), { initialProps: { on: false } });
    expect(html()).not.toHaveAttribute('data-has-chat-dock');
    rerender({ on: true });
    expect(html()).toHaveAttribute('data-has-chat-dock');
  });
});

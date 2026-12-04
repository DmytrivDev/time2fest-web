/**
 * Пакет 4.5 (рішення власника 2026-12-04): підказка мапи на десктопі передстартового сайту. Мапа затемнена від першого
 * заходу; коли на екрані половина мапи — анімація один раз, згасає, і більше ніде не показується (localStorage, спільний
 * ключ головної й «Країн»). Ctrl + колесо — одразу згасити.
 */
import { act, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapWheelHintOnce, WHEEL_HINT_KEY } from '@/components/map/parts/MapWheelHintOnce';
import { prelaunchMessages } from '@/lib/prelaunch/messages';

let top = 2000;
function Harness() {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={(el) => {
        ref.current = el;
        if (el) el.getBoundingClientRect = () => ({ top, bottom: top + 600, height: 600, left: 0, right: 1000, width: 1000, x: 0, y: top, toJSON: () => ({}) });
      }}
      data-box=""
    >
      <MapWheelHintOnce boxRef={ref} />
    </div>
  );
}

function setup() {
  return render(
    <NextIntlClientProvider locale="en" messages={prelaunchMessages('en') as never}>
      <Harness />
    </NextIntlClientProvider>,
  );
}

const scroll = () => act(() => void window.dispatchEvent(new Event('scroll')));

describe('Підказка мапи один раз (пакет 4.5)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    top = 2000;
    Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
  });
  afterEach(() => vi.useRealTimers());

  it('затемнено від першого заходу; на половині мапи — анімація, згасає й запам’ятовується', () => {
    const { container } = setup();
    const hint = () => container.querySelector('[data-map-wheel-hint]');
    expect(hint()?.getAttribute('data-map-wheel-hint')).toBe('armed');
    // Мапа ще нижче екрана — лише затемнення, без анімації.
    act(() => vi.advanceTimersByTime(1000));
    expect(hint()?.getAttribute('data-map-wheel-hint')).toBe('armed');
    // Доскролили до половини мапи (середина — на 850 < 900).
    top = 550;
    scroll();
    act(() => vi.advanceTimersByTime(20));
    act(() => vi.advanceTimersByTime(300));
    expect(hint()?.getAttribute('data-map-wheel-hint')).toBe('play');
    expect(hint()?.textContent).toContain('Ctrl');
    expect(window.localStorage.getItem(WHEEL_HINT_KEY)).toBe('1');
    act(() => vi.advanceTimersByTime(150 + 2 * 1600));
    expect(hint()?.getAttribute('data-leaving')).toBe('true');
    act(() => vi.advanceTimersByTime(300));
    expect(hint()).toBeNull();
  });

  it('уже показували — підказки немає взагалі (і звичайне колесо її не викликає)', () => {
    window.localStorage.setItem(WHEEL_HINT_KEY, '1');
    const { container } = setup();
    expect(container.querySelector('[data-map-wheel-hint]')).toBeNull();
    const box = container.querySelector('[data-box]')!;
    act(() => void box.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true })));
    expect(container.querySelector('[data-map-wheel-hint]')).toBeNull();
  });

  it('Ctrl + колесо гасить затемнення й запам’ятовує', () => {
    const { container } = setup();
    const box = container.querySelector('[data-box]')!;
    act(() => void box.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true })));
    expect(container.querySelector('[data-map-wheel-hint]')?.getAttribute('data-leaving')).toBe('true');
    expect(window.localStorage.getItem(WHEEL_HINT_KEY)).toBe('1');
    act(() => vi.advanceTimersByTime(300));
    expect(container.querySelector('[data-map-wheel-hint]')).toBeNull();
  });
});

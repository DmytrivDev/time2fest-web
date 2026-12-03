// Передстарт 1.7 (юніт, компонент): на десктопі мапа масштабується лише Ctrl / ⌘ + колесом; звичайне колесо прокручує
// сторінку (без preventDefault) і показує підказку, що згасає за ~1,5 с.
import { act, fireEvent, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildMapModel, type ZoneMapGeometry } from '@/lib/map/model';
import { ZoneMap } from '@/components/map/ZoneMap';
import geometryJson from '@/data/zonemap.json';
import uk from '@/messages/uk.json';
import { data } from '@/lib/data/load';
import { TimeProvider } from '@/lib/time/TimeProvider';
import { TimeMachine } from '@/lib/time/timeMachine';

const geometry = geometryJson as unknown as ZoneMapGeometry;
const model = buildMapModel(data);

function setup(layout: 'desktop' | 'phone' = 'desktop') {
  const machine = new TimeMachine({ at: Date.parse('2026-12-31T23:50:00Z'), speed: 0 });
  const view = render(
    <NextIntlClientProvider locale="uk" messages={uk as never}>
      <TimeProvider source={machine}>
        <ZoneMap zones={model.zones} cities={model.cities} geometry={geometry} layout={layout} />
      </TimeProvider>
    </NextIntlClientProvider>,
  );
  const box = view.container.querySelector<HTMLElement>('[data-zone-map-scroll]')!;
  const wheel = (init: WheelEventInit) => {
    const e = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      clientX: 10,
      clientY: 10,
      ...init,
    });
    act(() => {
      box.dispatchEvent(e);
    });
    return e;
  };
  return { view, box, wheel };
}

describe('Мапа: колесо на десктопі', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('звичайне колесо не масштабує й не гасить прокрутку сторінки, показує підказку й згасає', () => {
    const { box, wheel } = setup();
    const e = wheel({ deltaY: -100 });
    expect(e.defaultPrevented).toBe(false);
    expect(box.dataset.zoomed).toBe('false');
    const hint = box.querySelector('[data-map-wheel-hint]');
    expect(hint).not.toBeNull();
    expect(hint!.textContent).toContain('Ctrl + колесо — щоб наблизити');
    expect(hint!.querySelector('svg')).not.toBeNull();
    expect(hint!.getAttribute('role')).toBe('status');
    act(() => vi.advanceTimersByTime(1500));
    expect(box.querySelector('[data-map-wheel-hint]')?.getAttribute('data-leaving')).toBe('true');
    act(() => vi.advanceTimersByTime(300));
    expect(box.querySelector('[data-map-wheel-hint]')).toBeNull();
  });

  it('Ctrl + колесо (і щипок тачпада) масштабує мапу й не дає браузеру масштабувати сторінку', () => {
    const { box, wheel } = setup();
    const e = wheel({ deltaY: -300, ctrlKey: true });
    expect(e.defaultPrevented).toBe(true);
    expect(box.dataset.zoomed).toBe('true');
    expect(box.querySelector('[data-map-wheel-hint]')).toBeNull();
  });

  it('⌘ + колесо (Mac) теж масштабує', () => {
    const { box, wheel } = setup();
    const e = wheel({ deltaY: -300, metaKey: true });
    expect(e.defaultPrevented).toBe(true);
    expect(box.dataset.zoomed).toBe('true');
  });

  it('поки видно підказку колеса, плашки наведення немає (передстарт 4a); після згасання плашка повертається', () => {
    const { box, wheel } = setup();
    const ua = box.querySelector('g[data-zone="utc+0200"] path.t2f-zone-land[data-iso="UA"]')!;
    fireEvent.pointerOver(ua);
    act(() => vi.advanceTimersByTime(400));
    expect(box.querySelector('[data-zone-map-tip]')).not.toBeNull();
    wheel({ deltaY: -100 });
    expect(box.querySelector('[data-map-wheel-hint]')).not.toBeNull();
    expect(box.querySelector('[data-zone-map-tip]')).toBeNull();
    act(() => vi.advanceTimersByTime(1500));
    expect(box.querySelector('[data-zone-map-tip]')).toBeNull(); // згасає — ще не повертаємо
    act(() => vi.advanceTimersByTime(300));
    expect(box.querySelector('[data-map-wheel-hint]')).toBeNull();
    expect(box.querySelector('[data-zone-map-tip]')).not.toBeNull();
  });

  it('телефон: підказки колеса немає', () => {
    const { box, wheel } = setup('phone');
    wheel({ deltaY: -100 });
    expect(box.querySelector('[data-map-wheel-hint]')).toBeNull();
  });
});

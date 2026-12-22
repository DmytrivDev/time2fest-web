// Лічильник воронки в повному сайті (2026-12-22): FunnelCounter у кореневій розкладці; переходи без перезавантаження
// (зміна адреси) перезапускають пошук блоку «Що дає пас» на новій сторінці; кожен крок однаково рахується раз.
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let pathname = '/';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));

import { FunnelCounter } from '@/components/prelaunch/FunnelCounter';
import { resetFunnelForTest } from '@/lib/analytics/funnel';

let sent: string[] = [];
const steps = () => sent.map((b) => new URLSearchParams(b).get('s'));
const observers: { cb: IntersectionObserverCallback; el?: Element }[] = [];

beforeEach(() => {
  sent = [];
  observers.length = 0;
  resetFunnelForTest({ send: (b) => void sent.push(b), enabled: true });
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private readonly rec: { cb: IntersectionObserverCallback; el?: Element };
      constructor(cb: IntersectionObserverCallback) {
        this.rec = { cb };
        observers.push(this.rec);
      }
      observe(el: Element) {
        this.rec.el = el;
      }
      disconnect() {}
    },
  );
  window.history.replaceState(null, '', '/?utm_campaign=nye27&utm_content=ad1');
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('FunnelCounter у повному сайті', () => {
  it('після переходу на сторінку з блоком переваг рахує perks; повтор — ні', () => {
    pathname = '/';
    const { rerender } = render(<FunnelCounter />);
    expect(observers).toHaveLength(0);

    const perks = document.createElement('section');
    perks.setAttribute('data-block', 'pass-perks');
    document.body.appendChild(perks);
    pathname = '/pass/';
    rerender(<FunnelCounter />);
    const o = observers.find((x) => x.el === perks);
    expect(o).toBeDefined();
    act(() => o!.cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    // Людина дійшла до переваг раніше за 2 с — вхід з оголошення рахується першим.
    expect(steps()).toEqual(['entry', 'perks']);

    pathname = '/';
    rerender(<FunnelCounter />);
    pathname = '/pass/';
    rerender(<FunnelCounter />);
    const again = observers.filter((x) => x.el === perks).at(-1)!;
    act(() => again.cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    expect(steps()).toEqual(['entry', 'perks']);
  });
});

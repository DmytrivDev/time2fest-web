import { readFileSync } from 'node:fs';
import { act } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import x from '@/components/live/nowNextScreen.module.css';

vi.mock('@/lib/i18n/basePath', async (orig) => ({ ...(await orig<typeof import('@/lib/i18n/basePath')>()), FULL_SITE_BUILD: true }));

const { NowNextByScreen } = await import('@/components/live/NowNextByScreen');
const { TABLET_PORTRAIT_QUERY } = await import('@/components/shell/OverlayManager');

const view = (layout: string, primary: boolean) => (
  <section data-variant={layout} id={primary ? 'now-next' : undefined}>
    {layout}
  </section>
);

function mockScreen(tablet: boolean) {
  window.matchMedia = ((q: string) => ({
    matches: q === TABLET_PORTRAIT_QUERY ? tablet : false,
    media: q,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

/**
 * «Зараз і далі» без перебудови на планшеті (2026-12-23): статичний HTML — обидва варіанти, видимий обирає CSS тим самим
 * запитом, що й `useTabletPortrait`; після гідратації лишається той самий вузол видимого варіанта.
 */
describe('NowNextByScreen', () => {
  it('статичний HTML: список і сітка, у кожного своя обгортка; `id` секції — лише в одного', () => {
    const html = renderToString(<NowNextByScreen render={view} />);
    expect(html).toContain('data-variant="stack"');
    expect(html).toContain('data-variant="grid"');
    expect(html.match(/id="now-next"/g)).toHaveLength(1);
    expect(html).toContain(`class="${x.notTablet}"`);
    expect(html).toContain(`class="${x.tablet}"`);
  });

  it('CSS: той самий медіазапит, що `TABLET_PORTRAIT_QUERY`; прихований варіант — display: none', () => {
    const css = readFileSync('components/live/nowNextScreen.module.css', 'utf8');
    expect(css).toContain(`@media ${TABLET_PORTRAIT_QUERY}`);
    expect(css).toMatch(/\.tablet \{\s*display: none;/);
  });

  for (const tablet of [true, false]) {
    it(`гідратація (${tablet ? 'планшет-портрет' : 'телефон'}): лишається один варіант, той самий вузол, з id`, async () => {
      mockScreen(false);
      const container = document.createElement('div');
      container.innerHTML = renderToString(<NowNextByScreen render={view} />);
      document.body.appendChild(container);
      const keep = container.querySelector(`[data-variant="${tablet ? 'grid' : 'stack'}"]`);
      mockScreen(tablet);
      await act(async () => {
        hydrateRoot(container, <NowNextByScreen render={view} />);
      });
      const left = container.querySelectorAll('[data-variant]');
      expect(left).toHaveLength(1);
      expect(left[0]).toBe(keep);
      expect(left[0]!.id).toBe('now-next');
      container.remove();
    });
  }
});

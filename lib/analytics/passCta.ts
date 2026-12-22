/**
 * Кліки кнопок паса (GA4 `pass_cta_click`): «Get the pass», «What the pass gives you», «Новорічний пас» у шапці й меню,
 * «Оформити пас» у вікнах пропозиції. Параметри: `cta` (`get_pass` / `pass_details` / `pass_page`) і `location`
 * (сторінка й блок, `clickLocation`). Посилання ловить делегований слухач (`GaClickEvents`), кнопки — `useGetPass`;
 * один клік — одна подія (позначка на події браузера).
 */
import { clickLocation, trackEvent } from './track';
import { funnelStep } from './funnel';

export type PassCta = 'get_pass' | 'pass_details' | 'pass_page';

const seen = new WeakSet<Event>();

export function trackPassCta(cta: PassCta, target: Element | null, native?: Event | null): void {
  if (native) {
    if (seen.has(native)) return;
    seen.add(native);
  }
  trackEvent('pass_cta_click', { cta, location: clickLocation(target) });
  funnelStep('cta');
}

/** Посилання на сторінку паса (будь-якою мовою): яка це кнопка; не паса — `null`. */
export function passLinkCta(href: string, base: string): PassCta | null {
  let url: URL;
  try {
    url = new URL(href, base);
  } catch {
    return null;
  }
  if (url.origin !== new URL(base).origin) return null;
  if (!/^\/(?:(?:uk|es|fr|en)\/)?pass\/?$/.test(url.pathname)) return null;
  if (url.hash === '#buy') return 'get_pass';
  if (url.hash === '#perks') return 'pass_details';
  return 'pass_page';
}

/** Делегований клік (фаза перехоплення на `document`): посилання на сторінку паса. */
export function onDocumentClick(e: MouseEvent): void {
  const a = (e.target as Element | null)?.closest?.('a[href]');
  // Посилання мови (`hreflang`: перемикач, підвал, меню, підказка) ведуть на ту саму сторінку іншою мовою — не кнопка паса.
  if (!a || a.hasAttribute('hreflang')) return;
  const cta = passLinkCta(a.getAttribute('href') ?? '', window.location.href);
  if (cta) trackPassCta(cta, a, e);
}

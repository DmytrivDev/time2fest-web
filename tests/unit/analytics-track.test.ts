import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clickLocation, trackEvent, trackEventBeforeLeave, trackLanguageSwitch, trackPassPurchase } from '@/lib/analytics/track';
import { onDocumentClick, passLinkCta } from '@/lib/analytics/passCta';

type W = Window & { gtag?: (...a: unknown[]) => void };

describe('GA4 events wrapper', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });
  afterEach(() => {
    delete (window as W).gtag;
  });

  it('does nothing and does not throw without gtag', async () => {
    expect(() => trackEvent('share', { method: 'native' })).not.toThrow();
    expect(() => trackPassPurchase('ord_1')).not.toThrow();
    await expect(trackEventBeforeLeave('begin_checkout')).resolves.toBeUndefined();
    expect(window.localStorage.getItem('t2f:ga-purchase:ord_1')).toBeNull();
  });

  it('sends an event and drops empty params', () => {
    const gtag = vi.fn();
    (window as W).gtag = gtag;
    trackEvent('add_to_calendar', { country: 'JP', zone: undefined, location: 'map' });
    expect(gtag).toHaveBeenCalledWith('event', 'add_to_calendar', { country: 'JP', location: 'map' });
  });

  it('swallows tag errors', () => {
    (window as W).gtag = () => {
      throw new Error('broken');
    };
    expect(() => trackEvent('share')).not.toThrow();
  });

  it('purchase: once per order, value from cents, pass item', () => {
    const gtag = vi.fn();
    (window as W).gtag = gtag;
    trackPassPurchase('ord_42', { amount: 700, currency: 'USD' });
    trackPassPurchase('ord_42', { amount: 700, currency: 'USD' });
    expect(gtag).toHaveBeenCalledTimes(2);
    expect(gtag).toHaveBeenCalledWith('event', 'conversion', {
      send_to: 'AW-18629396059/6BHfCInZssodENuMmLNF',
      value: 7,
      currency: 'USD',
      transaction_id: 'ord_42',
    });
    expect(gtag).toHaveBeenCalledWith('event', 'purchase', {
      transaction_id: 'ord_42',
      value: 7,
      currency: 'USD',
      items: [{ item_id: 'new-year-pass', item_name: 'New Year Pass', price: 7, quantity: 1 }],
    });
    trackPassPurchase('ord_43');
    expect(gtag).toHaveBeenCalledWith('event', 'purchase', expect.objectContaining({ transaction_id: 'ord_43', value: 7 }));
    expect(gtag).toHaveBeenLastCalledWith('event', 'conversion', expect.objectContaining({ transaction_id: 'ord_43', value: 7 }));
  });

  it('begin_checkout waits for event_callback before leaving', async () => {
    const gtag = vi.fn((_c: string, _n: string, p: { event_callback: () => void }) => p.event_callback());
    (window as W).gtag = gtag;
    await trackEventBeforeLeave('begin_checkout', { value: 7, currency: 'USD' });
    expect(gtag.mock.calls[0]![1]).toBe('begin_checkout');
  });

  it('begin_checkout does not hang when the tag never answers', async () => {
    vi.useFakeTimers();
    (window as W).gtag = vi.fn();
    const p = trackEventBeforeLeave('begin_checkout', {}, 500);
    vi.advanceTimersByTime(500);
    await expect(p).resolves.toBeUndefined();
    vi.useRealTimers();
  });

  it('language_switch: from/to, nothing when the language is the same', () => {
    const gtag = vi.fn();
    (window as W).gtag = gtag;
    trackLanguageSwitch('uk', 'lang-hint', 'en');
    trackLanguageSwitch('en', 'menu', 'en');
    expect(gtag).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith('event', 'language_switch', { from: 'en', to: 'uk', location: 'lang-hint' });
  });
});

describe('pass CTA clicks', () => {
  afterEach(() => {
    delete (window as W).gtag;
    document.body.innerHTML = '';
  });

  it('recognises pass links in every language', () => {
    const base = 'https://time2fest.com/uk/';
    expect(passLinkCta('/pass/#buy', base)).toBe('get_pass');
    expect(passLinkCta('/uk/pass/#perks', base)).toBe('pass_details');
    expect(passLinkCta('/es/pass/', base)).toBe('pass_page');
    expect(passLinkCta('/passport/', base)).toBeNull();
    expect(passLinkCta('https://creem.io/pass/', base)).toBeNull();
  });

  it('location: page without language + nearest block', () => {
    document.body.innerHTML = '<section data-block="pass-buy"><a id="a" href="/pass/#buy">x</a></section><header><a id="h" href="/pass/">p</a></header>';
    expect(clickLocation(document.getElementById('a'), '/uk/')).toBe('home:pass-buy');
    expect(clickLocation(document.getElementById('h'), '/fr/countries/')).toBe('countries:header');
  });

  it('delegated click sends pass_cta_click once per click', () => {
    const gtag = vi.fn();
    (window as W).gtag = gtag;
    document.body.innerHTML = '<header><a id="h" href="/pass/#perks"><span id="s">p</span></a></header>';
    const ev = new MouseEvent('click', { bubbles: true });
    Object.defineProperty(ev, 'target', { value: document.getElementById('s') });
    onDocumentClick(ev);
    onDocumentClick(ev);
    expect(gtag).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith('event', 'pass_cta_click', { cta: 'pass_details', location: 'home:header' });
  });
  it('language links to the pass page in another language are not pass CTAs', () => {
    const gtag = vi.fn();
    (window as W).gtag = gtag;
    document.body.innerHTML = '<footer><a id="l" href="/es/pass/" hreflang="es">Español</a></footer>';
    const ev = new MouseEvent('click', { bubbles: true });
    Object.defineProperty(ev, 'target', { value: document.getElementById('l') });
    onDocumentClick(ev);
    expect(gtag).not.toHaveBeenCalled();
  });
});

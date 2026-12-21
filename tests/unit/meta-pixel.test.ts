import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  META_PIXEL_ID,
  captureLandingFbclid,
  clearMetaCookies,
  ensureFbc,
  fbcOf,
  hasPrivacySignal,
  isMetaHost,
  isPassPath,
  loadMetaPixel,
  marketingAllowed,
  marketingStartFields,
  metaTrack,
  readCookie,
  resetLandingFbclid,
  trackMetaInitiateCheckout,
} from '@/lib/analytics/metaPixel';

type W = Window & { fbq?: ((...a: unknown[]) => void) & { queue?: unknown[][]; disablePushState?: boolean }; _fbq?: unknown };

const granted = { answered: true, marketing: true };
const FBP = 'fb.1.1766300000000.123456789';
const FBC = 'fb.1.1766300000000.IwAR0abc';

function clearCookies() {
  for (const c of document.cookie.split(';')) {
    const name = c.split('=')[0]?.trim();
    if (name) document.cookie = `${name}=; path=/; max-age=0`;
  }
}

describe('Meta Pixel gating', () => {
  it('production host only', () => {
    expect(isMetaHost('time2fest.com')).toBe(true);
    expect(isMetaHost('www.time2fest.com')).toBe(true);
    expect(isMetaHost('time2fest-web.vercel.app')).toBe(false);
    expect(isMetaHost('localhost')).toBe(false);
  });

  it('GPC and DNT block, marketing consent required', () => {
    expect(hasPrivacySignal({ globalPrivacyControl: true })).toBe(true);
    expect(hasPrivacySignal({ doNotTrack: '1' })).toBe(true);
    expect(hasPrivacySignal({}, { doNotTrack: '1' })).toBe(true);
    expect(hasPrivacySignal({ doNotTrack: '0', globalPrivacyControl: false })).toBe(false);
    expect(marketingAllowed(granted, {})).toBe(true);
    expect(marketingAllowed({ answered: true, marketing: false }, {})).toBe(false);
    expect(marketingAllowed({ answered: false, marketing: true }, {})).toBe(false);
    expect(marketingAllowed(granted, { globalPrivacyControl: true })).toBe(false);
  });

  it('pass page in every language', () => {
    for (const p of ['/pass', '/pass/', '/uk/pass/', '/es/pass', '/fr/pass/']) expect(isPassPath(p)).toBe(true);
    for (const p of ['/', '/uk/', '/gift/', '/uk/passport/', '/de/pass']) expect(isPassPath(p)).toBe(false);
  });
});

describe('Meta Pixel loader and events', () => {
  afterEach(() => {
    delete (window as W).fbq;
    delete (window as W)._fbq;
    document.head.querySelectorAll('script[src*="fbevents"]').forEach((s) => s.remove());
  });

  it('events are a no-op without the pixel', () => {
    expect(() => metaTrack('PageView')).not.toThrow();
    expect(() => trackMetaInitiateCheckout('pass-1', 7, 'USD', false)).not.toThrow();
  });

  it('loads once: script, autoConfig off, push-state off, init with our id', () => {
    loadMetaPixel();
    loadMetaPixel();
    expect(document.head.querySelectorAll('script[src="https://connect.facebook.net/en_US/fbevents.js"]')).toHaveLength(1);
    const fbq = (window as W).fbq!;
    expect(fbq.disablePushState).toBe(true);
    expect(fbq.queue).toEqual([
      ['set', 'autoConfig', false, META_PIXEL_ID],
      ['init', META_PIXEL_ID],
    ]);
  });

  it('InitiateCheckout carries value, currency and the event id', () => {
    const fbq = vi.fn();
    (window as W).fbq = fbq as unknown as W['fbq'];
    trackMetaInitiateCheckout('pass-abc', 7, 'USD', true);
    expect(fbq).toHaveBeenCalledWith(
      'track',
      'InitiateCheckout',
      expect.objectContaining({ value: 7, currency: 'USD', content_ids: ['new-year-pass'], content_category: 'gift' }),
      { eventID: 'pass-abc' },
    );
  });

  it('a throwing pixel never breaks the page', () => {
    (window as W).fbq = (() => {
      throw new Error('x');
    }) as unknown as W['fbq'];
    expect(() => metaTrack('PageView')).not.toThrow();
  });
});

describe('fbc / fbp cookies', () => {
  beforeEach(() => {
    clearCookies();
    resetLandingFbclid();
  });

  it('fbc format and cookie reading', () => {
    expect(fbcOf('IwAR0abc', 1766300000000)).toBe(FBC);
    expect(readCookie(`a=1; _fbp=${FBP}; _fbc=${encodeURIComponent(FBC)}`, '_fbc')).toBe(FBC);
    expect(readCookie('a=1', '_fbp')).toBeUndefined();
  });

  it('ensureFbc writes _fbc from the landing fbclid after consent, unless already set', () => {
    captureLandingFbclid('?utm_source=fb&fbclid=IwAR0abc');
    captureLandingFbclid('?fbclid=other'); // only the landing URL counts
    ensureFbc(document, { search: '', hostname: 'localhost', protocol: 'http:' } as Location, 1766300000000);
    expect(readCookie(document.cookie, '_fbc')).toBe(FBC);
    ensureFbc(document, { search: '', hostname: 'localhost', protocol: 'http:' } as Location, 1766309999999);
    expect(readCookie(document.cookie, '_fbc')).toBe(FBC);
    clearMetaCookies(document, 'localhost');
    expect(readCookie(document.cookie, '_fbc')).toBeUndefined();
  });

  it('ensureFbc ignores a malformed fbclid and leaves URL fbclid to Meta', () => {
    captureLandingFbclid('?fbclid=<script>');
    ensureFbc(document, { search: '', hostname: 'localhost', protocol: 'http:' } as Location, 1);
    expect(readCookie(document.cookie, '_fbc')).toBeUndefined();
    resetLandingFbclid();
    captureLandingFbclid('?fbclid=abc');
    ensureFbc(document, { search: '?fbclid=abc', hostname: 'localhost', protocol: 'http:' } as Location, 1);
    expect(readCookie(document.cookie, '_fbc')).toBeUndefined();
  });

  it('checkout start carries marketing only with consent and without a privacy signal', () => {
    const cookie = `_fbp=${FBP}; _fbc=${FBC}`;
    expect(marketingStartFields(granted, { cookie, nav: {} })).toEqual({ marketing: { fbp: FBP, fbc: FBC } });
    expect(marketingStartFields(granted, { cookie: '', nav: {} })).toEqual({ marketing: {} });
    expect(marketingStartFields({ answered: true, marketing: false }, { cookie, nav: {} })).toEqual({});
    expect(marketingStartFields(granted, { cookie, nav: { globalPrivacyControl: true } })).toEqual({});
    expect(marketingStartFields(granted, { cookie: '_fbp=garbage; _fbc=fb.1.x', nav: {} })).toEqual({ marketing: {} });
    expect(marketingStartFields(granted, null)).toEqual({});
  });
});

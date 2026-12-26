/**
 * Meta Pixel (owner decision 2026-12-21): measures New Year Pass purchases from Meta ads.
 * - Loaded only on the production host (time2fest.com), only after the "marketing" cookie category is granted, and never
 *   while the browser sends a privacy signal (Global Privacy Control or Do Not Track). `MetaPixelLoader` drives it.
 * - Browser events: PageView (every page, client-side navigations included), ViewContent (pass page), InitiateCheckout
 *   (the click that starts a pass checkout, buy or gift), Lead (an accepted application on `/apply/`). The purchase itself happens on Creem's hosted page, so the
 *   server sends `Purchase` through the Conversions API from the Creem webhook (`server/src/payments/metaCapi.ts`) —
 *   only for buyers who granted "marketing" when they started the checkout (`marketingStartFields`).
 * - Automatic configuration (button-click and page-metadata scraping) and automatic history PageViews are off: we send
 *   exactly the events above. No personal data in event parameters.
 */

export const META_PIXEL_ID = '797746076568797';

const PROD_HOSTS = new Set(['time2fest.com', 'www.time2fest.com']);
const FBC_MAX_AGE_S = 90 * 24 * 60 * 60;
/** Meta's own cookies (first-party): browser id and click id. */
export const META_COOKIES = ['_fbp', '_fbc'] as const;

export function isMetaHost(hostname: string): boolean {
  return PROD_HOSTS.has(hostname);
}

type PrivacyNavigator = { globalPrivacyControl?: unknown; doNotTrack?: unknown };
/** `window` (legacy IE/Safari `doNotTrack`); typed loosely because the DOM lib does not declare it. */
type PrivacyWindow = unknown;

/** The browser asks not to be tracked: GPC, or DNT = "1"/"yes". */
export function hasPrivacySignal(nav: PrivacyNavigator | undefined, win?: PrivacyWindow): boolean {
  if (!nav) return false;
  if (nav.globalPrivacyControl === true) return true;
  const dnt = nav.doNotTrack ?? (win as { doNotTrack?: unknown } | undefined)?.doNotTrack;
  return dnt === '1' || dnt === 'yes' || dnt === 1;
}

/** Consent as stored by the cookie banner (`stores/guest.ts`). */
export interface MarketingConsent {
  answered: boolean;
  marketing: boolean;
}

/** Marketing granted and no privacy signal. */
export function marketingAllowed(consent: MarketingConsent, nav?: PrivacyNavigator, win?: PrivacyWindow): boolean {
  return consent.answered && consent.marketing && !hasPrivacySignal(nav, win);
}

export function readCookie(cookieString: string, name: string): string | undefined {
  for (const part of cookieString.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() !== name) continue;
    const raw = part.slice(i + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return undefined;
}

/** `_fbc` value in Meta's format: `fb.1.<creation time ms>.<fbclid>`. */
export function fbcOf(fbclid: string, nowMs: number): string {
  return `fb.1.${nowMs}.${fbclid}`;
}

/** A plausible fbclid (URL-safe, bounded): anything else is ignored. */
export function validFbclid(v: string | null | undefined): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{1,500}$/.test(v);
}

/** `fbp` / `fbc` values we accept to pass on (Meta's `fb.<n>.<ms>.<value>` shape, bounded). */
export function validFbCookie(v: string | undefined): v is string {
  return typeof v === 'string' && v.length <= 600 && /^fb\.\d\.\d{10,14}\.[A-Za-z0-9_.-]+$/.test(v);
}

/** The registrable domain for Meta cookies: `.time2fest.com` on the production hosts, else host-only. */
function cookieDomain(hostname: string): string {
  return isMetaHost(hostname) ? '; domain=.time2fest.com' : '';
}

/**
 * The click id of the landing URL, kept in memory only (never stored before consent). The pixel may be loaded later
 * than the landing (consent given after navigating away from the `?fbclid=` URL), so `ensureFbc` sets `_fbc` from it.
 */
let landingFbclid: string | null = null;
let landingCaptured = false;

export function captureLandingFbclid(search: string): void {
  if (landingCaptured) return;
  landingCaptured = true;
  const v = new URLSearchParams(search).get('fbclid');
  landingFbclid = validFbclid(v) ? v : null;
}

/** Test hook. */
export function resetLandingFbclid(): void {
  landingFbclid = null;
  landingCaptured = false;
}

/** After consent: write `_fbc` from the click id when Meta's script has not (and the current URL has none of its own). */
export function ensureFbc(doc: Document, loc: Location, nowMs: number): void {
  const fromUrl = new URLSearchParams(loc.search).get('fbclid');
  // fbevents.js itself writes `_fbc` when the current URL carries `fbclid`.
  if (validFbclid(fromUrl)) return;
  if (landingFbclid === null || readCookie(doc.cookie, '_fbc') !== undefined) return;
  doc.cookie = `_fbc=${fbcOf(landingFbclid, nowMs)}; path=/; max-age=${FBC_MAX_AGE_S}; SameSite=Lax${loc.protocol === 'https:' ? '; Secure' : ''}${cookieDomain(loc.hostname)}`;
}

/** On revoke: remove Meta's cookies (both the domain-wide and the host-only variant). */
export function clearMetaCookies(doc: Document, hostname: string): void {
  for (const name of META_COOKIES) {
    doc.cookie = `${name}=; path=/; max-age=0`;
    if (isMetaHost(hostname)) doc.cookie = `${name}=; path=/; max-age=0; domain=.time2fest.com`;
  }
}

type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[][];
  push: Fbq;
  loaded: boolean;
  version: string;
  disablePushState?: boolean;
};
type FbqWindow = Window & { fbq?: Fbq; _fbq?: Fbq };

/** Meta's base code (the `fbq` queue stub + async `fbevents.js`), then `init`. Idempotent. */
export function loadMetaPixel(win: Window = window, doc: Document = document): void {
  const w = win as FbqWindow;
  if (w.fbq) return;
  const n = function (...args: unknown[]) {
    if (n.callMethod) n.callMethod(...args);
    else n.queue.push(args);
  } as Fbq;
  n.push = n;
  n.loaded = true;
  n.version = '2.0';
  n.queue = [];
  // We send PageView ourselves on route changes; Meta's history listener would double it.
  n.disablePushState = true;
  w.fbq = n;
  w._fbq ??= n;
  const s = doc.createElement('script');
  s.async = true;
  s.src = 'https://connect.facebook.net/en_US/fbevents.js';
  doc.head.appendChild(s);
  n('set', 'autoConfig', false, META_PIXEL_ID);
  n('init', META_PIXEL_ID);
}

function fbqOf(): Fbq | null {
  if (typeof window === 'undefined') return null;
  const f = (window as FbqWindow).fbq;
  return typeof f === 'function' ? f : null;
}

export type MetaParams = Record<string, string | number | readonly string[]>;

/** Send a standard event when the pixel is loaded; otherwise nothing. Never throws. */
export function metaTrack(event: string, params?: MetaParams, eventId?: string): void {
  const f = fbqOf();
  if (!f) return;
  try {
    if (eventId !== undefined) f('track', event, params ?? {}, { eventID: eventId });
    else if (params !== undefined) f('track', event, params);
    else f('track', event);
  } catch {
    /* a broken pixel never breaks the site */
  }
}

/** Pass product for Meta events (no personal data). */
export const META_PASS = { content_ids: ['new-year-pass'], content_type: 'product', content_name: 'New Year Pass' } as const;

/** The pass page in any language: `/pass`, `/uk/pass/`, … */
export function isPassPath(pathname: string): boolean {
  return /^\/(?:(?:uk|es|fr|en)\/)?pass\/?$/.test(pathname);
}

/** InitiateCheckout on the click that starts the pass checkout; `eventId` = the checkout's client id. */
export function trackMetaInitiateCheckout(eventId: string, value: number, currency: string, gift: boolean): void {
  metaTrack('InitiateCheckout', { ...META_PASS, value, currency, num_items: 1, ...(gift ? { content_category: 'gift' } : {}) }, eventId);
}

let streamerLeadDone = false;

/** Lead: the first accepted Streamer Pass application of this page load. Nothing about the person or the channel. */
export function trackMetaStreamerLead(): void {
  if (streamerLeadDone) return;
  streamerLeadDone = true;
  const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  metaTrack('Lead', { content_name: 'Streamer Pass application' }, id);
}

/** Test hook. */
export function resetStreamerLead(): void {
  streamerLeadDone = false;
}

/** What `POST /api/checkout` carries for the Conversions API (field present = marketing consent at checkout start). */
export interface MarketingStart {
  fbp?: string;
  fbc?: string;
}

/**
 * `{ marketing: {fbp?, fbc?} }` when the buyer allows marketing (and sends no privacy signal); otherwise `{}` — then the
 * server never reports the purchase to Meta.
 */
export function marketingStartFields(
  consent: MarketingConsent,
  env: { cookie: string; nav?: PrivacyNavigator; win?: PrivacyWindow } | null = typeof document === 'undefined' ? null : { cookie: document.cookie, nav: navigator, win: window },
): { marketing?: MarketingStart } {
  if (env === null || !marketingAllowed(consent, env.nav, env.win)) return {};
  const fbp = readCookie(env.cookie, '_fbp');
  const fbc = readCookie(env.cookie, '_fbc');
  return { marketing: { ...(validFbCookie(fbp) ? { fbp } : {}), ...(validFbCookie(fbc) ? { fbc } : {}) } };
}

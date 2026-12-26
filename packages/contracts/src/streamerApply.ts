/**
 * Streamer Pass application (owner decision 2026-12-26, the page `/apply/`). Types and pure helpers only, shared by the form,
 * the edge Worker (which stores the application, imported there by relative path) and the server's subject data.
 * An application never issues a pass: the owner checks the channel by hand and creates an invitation himself.
 */
import { normalizeChannelUrl } from './streamer';

export const APPLY_PATH = '/api/streamers/apply';
export const APPLY_NAME_MAX = 60;
/** Channel names on YouTube are up to 100; an invitation takes the first `CHANNEL_NAME_MAX` characters. */
export const APPLY_CHANNEL_NAME_MAX = 100;
export const APPLY_EMAIL_MAX = 254;
/** Room for the tracking tail of a link shared from an app; the clean link still has the limit of `normalizeChannelUrl`. */
const APPLY_URL_RAW_MAX = 1_000;
/** Hidden field: a person never sees it, a script fills it. */
export const APPLY_TRAP = 't2f_topic';
/** How long an application is kept (the Privacy Policy names it). */
export const APPLY_KEEP_DAYS = 60;

export const APPLY_PLATFORMS = ['youtube', 'twitch', 'tiktok', 'kick', 'instagram', 'facebook', 'other'] as const;
export type ApplyPlatform = (typeof APPLY_PLATFORMS)[number];
export const APPLY_LOCALES = ['en', 'uk', 'es', 'fr'] as const;
export type ApplyLocale = (typeof APPLY_LOCALES)[number];

export const APPLY_FIELDS = ['channel', 'name', 'channelName', 'email'] as const;
export type ApplyField = (typeof APPLY_FIELDS)[number];
export type ApplyInput = Record<ApplyField, string>;

/** Which ad brought the person: `utm_*` of the page address, only these four. Optional and never a reason to refuse. */
export const APPLY_UTM = ['source', 'medium', 'campaign', 'content'] as const;
export type ApplyUtm = Partial<Record<(typeof APPLY_UTM)[number], string>>;

/** Keeps the valid values and silently drops the rest; `undefined` - nothing is left. */
export function cleanApplyUtm(x: unknown): ApplyUtm | undefined {
  if (typeof x !== 'object' || x === null) return undefined;
  const out: ApplyUtm = {};
  for (const k of APPLY_UTM) {
    const v = (x as Record<string, unknown>)[k];
    if (typeof v === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(v)) out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** The same from the query string of the page (`?utm_source=...`). */
export function applyUtmOf(search: string): ApplyUtm | undefined {
  const q = new URLSearchParams(search);
  return cleanApplyUtm(Object.fromEntries(APPLY_UTM.map((k) => [k, q.get(`utm_${k}`)])));
}

export interface ApplyClean {
  channelUrl: string;
  platform: ApplyPlatform;
  name: string;
  channelName: string;
  email: string;
}
export type ApplyFieldError = 'empty' | 'invalid' | 'long';
export type ApplyCheck = { ok: true; value: ApplyClean } | { ok: false; errors: Partial<Record<ApplyField, ApplyFieldError>> };

const HOSTS: readonly (readonly [string, ApplyPlatform])[] = [
  ['youtube.com', 'youtube'],
  ['youtu.be', 'youtube'],
  ['twitch.tv', 'twitch'],
  ['tiktok.com', 'tiktok'],
  ['kick.com', 'kick'],
  ['instagram.com', 'instagram'],
  ['facebook.com', 'facebook'],
  ['fb.com', 'facebook'],
  ['fb.me', 'facebook'],
];
const TRACKING = /^(utm_.*|si|igsh|igshid|fbclid|gclid|mibextid|feature|_t|_r|is_from_webapp|sender_device)$/i;

export function applyPlatformOf(url: string): ApplyPlatform {
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return 'other';
  }
  return HOSTS.find(([d]) => host === d || host.endsWith(`.${d}`))?.[1] ?? 'other';
}

/** The channel link without tracking parameters; a missing `https://` is added. `null` - not a link to a channel. */
export function cleanApplyChannel(x: string): string | null {
  const raw = x.trim();
  if (raw === '' || raw.length > APPLY_URL_RAW_MAX || /\s/.test(raw)) return null;
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  u.hash = '';
  const url = normalizeChannelUrl(u.toString());
  if (url === null) return null;
  // `twitch.tv/` alone names no channel.
  return applyPlatformOf(url) !== 'other' && new URL(url).pathname === '/' ? null : url;
}

/** One key per channel: the same channel opened from the app, from `m.` or on its «videos» tab is still one application. */
export function applyChannelKey(url: string): string {
  const u = new URL(url);
  const host = u.hostname.toLowerCase().replace(/^(www|m|web)\./, '');
  const platform = applyPlatformOf(url);
  const path = u.pathname.replace(/\/+$/, '');
  const first = `/${path.split('/')[1] ?? ''}`;
  if (platform === 'other' || (platform === 'youtube' && !first.startsWith('/@')) || first === '/profile.php') return `${host}${path}${u.search}`;
  // A short or shared link (`/share/…`, `/c/…`) keeps its whole path.
  return `${host}${path.split('/').length > 2 && platform !== 'twitch' && !first.startsWith('/@') ? path : first.toLowerCase()}`;
}

/** Trimmed, one line, without control and invisible direction characters. */
const cleanLine = (x: string): string =>
  x
    .normalize('NFC')
    .replace(/[\p{Cc}\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The same check in the form and at the edge. */
export function checkApply(input: Partial<Record<ApplyField, unknown>>): ApplyCheck {
  const text = (k: ApplyField): string => (typeof input[k] === 'string' ? (input[k] as string) : '');
  const errors: Partial<Record<ApplyField, ApplyFieldError>> = {};
  const channelUrl = cleanApplyChannel(text('channel'));
  if (text('channel').trim() === '') errors.channel = 'empty';
  else if (channelUrl === null) errors.channel = 'invalid';
  const line = (k: 'name' | 'channelName', max: number): string => {
    const v = cleanLine(text(k));
    if (v === '') errors[k] = 'empty';
    else if ([...v].length > max) errors[k] = 'long';
    return v;
  };
  const name = line('name', APPLY_NAME_MAX);
  const channelName = line('channelName', APPLY_CHANNEL_NAME_MAX);
  const email = text('email').trim().toLowerCase();
  if (email === '') errors.email = 'empty';
  else if (email.length > APPLY_EMAIL_MAX || !/^[^\s@<>"(),;:\\]+@[^\s@<>"(),;:\\]+\.[^\s@<>"(),;:\\]{2,}$/.test(email)) errors.email = 'invalid';
  if (channelUrl === null || Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { channelUrl, platform: applyPlatformOf(channelUrl), name, channelName, email } };
}

/**
 * A stored application: one JSON object `<env prefix>streamer-apply/app/<id>.json` in the private R2 bucket of the edge's own
 * state (`opsBucketOf`), next to a marker `mail/<sha256 of the email>` that holds the id. The owner's decision is a separate
 * object `decision/<id>.json`, so the edge and the dashboard never write the same one.
 */
export interface StoredApplication extends ApplyClean {
  id: string;
  /** Epoch ms. */
  at: number;
  locale: ApplyLocale;
  utm?: ApplyUtm;
  /** Later applications for the same channel or from the same address (at most `APPLY_ALSO_MAX`): the owner sees them, the sender does not. */
  also?: ({ at: number; utm?: ApplyUtm } & ApplyClean)[];
}
export const APPLY_ALSO_MAX = 3;
/** Under the environment prefix of the bucket. */
export const APPLY_KEYS = { app: 'streamer-apply/app/', mail: 'streamer-apply/mail/', decision: 'streamer-apply/decision/', ip: 'streamer-apply/ip/' } as const;

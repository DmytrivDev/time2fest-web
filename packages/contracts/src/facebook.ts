/**
 * Facebook streams (SPEC-21b). Zod-free. There is no API access to Facebook and nothing here (or on the server) opens a
 * Facebook page: an address is only read as text. A stream is known by its video number under the key `fb:<number>`, which
 * can never be taken for an 11-character YouTube id.
 */
import { VIDEO_ID_PATTERN } from './streams';

export const FACEBOOK_ID_PATTERN = /^fb:[1-9]\d{5,19}$/;
/** The id of a candidate: a YouTube video or a Facebook one. */
export const CANDIDATE_ID_PATTERN = /^(?:[A-Za-z0-9_-]{11}|fb:[1-9]\d{5,19})$/;
export const FACEBOOK_URL_MAX = 500;

export const isFacebookId = (id: string | null | undefined): boolean => typeof id === 'string' && FACEBOOK_ID_PATTERN.test(id);

/** Why an address is not taken: a short link says nothing without a request; the rest is not the address of one video. */
export const FACEBOOK_REFUSALS = ['facebook-short-link', 'facebook-not-video'] as const;
export type FacebookRefusal = (typeof FACEBOOK_REFUSALS)[number];
export type FacebookAddress = { ok: true; id: string; page: string | null } | { ok: false; reason: FacebookRefusal };

const HOST = /^(?:(?:www|m|web|mbasic|[a-z]{2}-[a-z]{2})\.)?facebook\.com$/;
const NUMBER = /^[1-9]\d{5,19}$/;
const PAGE = /^[\p{L}\p{M}\p{N}._-]{2,80}$/u;
/** First parts of a path that are Facebook's own, never a page. */
const NOT_PAGES = new Set(['watch', 'groups', 'reel', 'reels', 'share', 'sharer', 'login', 'events', 'plugins', 'dialog', 'people', 'pages', 'stories', 'hashtag', 'marketplace', 'gaming', 'photo', 'flx', 'checkpoint', 'recover']);

/**
 * The public address of one video or live: `/watch/?v=`, `/watch/live/?v=`, `/video.php?v=`, `/<page>/videos/<number>`
 * (also with a title before the number). Everything else in the address is dropped. Profiles, groups, reels, sharing, login
 * and redirect addresses, other hosts, ports and user names in the address are refused.
 */
export function parseFacebookUrl(raw: string): FacebookAddress {
  const refuse = (reason: FacebookRefusal): FacebookAddress => ({ ok: false, reason });
  let url: URL;
  let parts: string[];
  try {
    url = new URL(raw.trim());
    parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return refuse('facebook-not-video');
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.port || url.username || url.password) return refuse('facebook-not-video');
  if (/^(?:www\.)?fb\.watch$/.test(url.hostname)) return refuse('facebook-short-link');
  if (!HOST.test(url.hostname)) return refuse('facebook-not-video');
  const found = (n: string | undefined, page: string | null): FacebookAddress => (n && NUMBER.test(n) ? { ok: true, id: `fb:${n}`, page } : refuse('facebook-not-video'));
  const path = parts.join('/');
  if (path === 'watch' || path === 'watch/live' || path === 'video.php') {
    const v = url.searchParams.getAll('v');
    return found(v.length === 1 ? v[0] : undefined, null);
  }
  const [page = '', section] = parts;
  if (section !== 'videos' || parts.length < 3 || parts.length > 4 || NOT_PAGES.has(page.toLowerCase()) || !PAGE.test(page) || page.endsWith('.php')) return refuse('facebook-not-video');
  return found(parts.at(-1), /^\d+$/.test(page) ? null : page);
}

/** The address a Facebook key stands for: the form Facebook documents for its embedded player. */
export const facebookUrl = (id: string): string => `https://www.facebook.com/video.php?v=${id.slice(3)}`;

/** The page of a candidate or a source, to open by hand. */
export const streamPageUrl = (id: string): string =>
  isFacebookId(id) ? facebookUrl(id) : VIDEO_ID_PATTERN.test(id) ? `https://www.youtube.com/watch?v=${id}` : '';

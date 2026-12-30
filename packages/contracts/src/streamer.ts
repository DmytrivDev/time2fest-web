/**
 * Streamer Pass wire vocabulary (SPEC-27). Types and pure helpers only: zod-free, re-exported from `index.ts`.
 * A streamer is an account with an active `streamers` row (bought, or claimed from an invitation). Everything another
 * person sees about a streamer (badge, picture, channel, «on the site now») comes from ONE public directory joined by the
 * chat author id, so a removal reaches old messages too and the chat wire stays as it was.
 */
import type { Money } from './site';

export const STREAMER_PLATFORMS = ['twitch', 'youtube', 'other'] as const;
export type StreamerPlatform = (typeof STREAMER_PLATFORMS)[number];

export const CHANNEL_NAME_MAX = 40;
export const CHANNEL_URL_MAX = 200;

/** The picture as uploaded: already cropped and re-encoded by the browser. */
export const AVATAR_SIDE = 256;
export const AVATAR_MAX_BYTES = 80 * 1024;
export const AVATAR_TYPES = ['image/webp', 'image/jpeg', 'image/png'] as const;
export type AvatarType = (typeof AVATAR_TYPES)[number];

/** Beat of an open page of a streamer, and how long one beat keeps them in the list. */
export const STREAMER_BEAT_MS = 60_000;
export const STREAMER_ONLINE_MS = 150_000;

/** Invitation code: 8 characters without look-alikes (no 0 O 1 I L); any letter case is accepted. */
export const STREAMER_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const STREAMER_CODE_PATTERN = /^[A-HJKMNP-Z2-9]{8}$/;
export const normalizeStreamerCode = (x: unknown): string | null => {
  if (typeof x !== 'string') return null;
  const v = x.trim().toUpperCase();
  return STREAMER_CODE_PATTERN.test(v) ? v : null;
};

export interface StreamerChannel {
  name: string;
  url: string;
  platform: StreamerPlatform;
}

/** One entry of the public directory. */
export interface StreamerPublic {
  /** The chat author id (`ChatAuthorWire.id`). */
  authorId: string;
  nick: string;
  flagCode: string;
  /** Path of the picture (`/api/streamers/avatar/<id>`); absent - the flag is shown. */
  avatar?: string;
  channel?: StreamerChannel;
  /** The project's own account: the site logo in place of the picture. */
  owner?: true;
  online: boolean;
}

/** `GET /api/streamers` (public, cached by the edge). `product` absent - the pass is not on sale (no third option). */
export interface StreamerDirectory {
  at: number;
  streamers: StreamerPublic[];
  product?: { price: Money; priceVersion: number };
}

/** `GET /api/me/streamer`: `null` - not a streamer. */
export interface MyStreamer {
  source: 'purchase' | 'invite';
  channel: StreamerChannel | null;
  avatar: string | null;
  /** The owner switched the badge and the picture off. */
  hidden: boolean;
}

/** `PATCH /api/me/streamer`: `channel: null` clears the channel. */
export interface MyStreamerPatch {
  channel: StreamerChannel | null;
}

export const STREAMER_INVITE_STATUSES = ['ready', 'used', 'revoked', 'expired'] as const;
export type StreamerInviteStatus = (typeof STREAMER_INVITE_STATUSES)[number];

/** `POST /api/streamers/invite/lookup {code}`: only the nick and the channel name, never a contact. */
export interface StreamerInvitePublic {
  status: StreamerInviteStatus;
  nick: string;
  channelName?: string;
  /** The signed-in account is the one that used it. */
  mine: boolean;
  /** Approved after an application from `/apply/`: the page says so. Absent - a gift from us. */
  origin?: 'application';
}

/** `POST /api/streamers/invite/claim {code}`. */
export interface StreamerClaimResult {
  status: 'activated';
  /** The nick was saved in the profile; `false` - taken, or the account already had its own. */
  nickApplied: boolean;
}

export const STREAMER_CLAIM_REASONS = ['invite-used', 'invite-revoked', 'invite-expired', 'streamer-owned', 'sign-in-required'] as const;
export type StreamerClaimReason = (typeof STREAMER_CLAIM_REASONS)[number];

export const STREAMER_PATCH_REASONS = ['channel-name', 'channel-url', 'not-streamer'] as const;
export const AVATAR_REASONS = ['avatar-type', 'avatar-size', 'not-streamer'] as const;

/** https only, no credentials, a host with a dot; `null` - refused. A missing scheme is added. */
export function normalizeChannelUrl(x: unknown): string | null {
  if (typeof x !== 'string') return null;
  const raw = x.trim();
  if (raw === '' || raw.length > CHANNEL_URL_MAX || /\s/.test(raw)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    return null;
  }
  if (u.protocol === 'http:') u.protocol = 'https:';
  if (u.protocol !== 'https:' || u.username !== '' || u.password !== '' || u.port !== '' || !u.hostname.includes('.')) return null;
  const out = u.toString();
  return out.length > CHANNEL_URL_MAX ? null : out;
}

/** The platform a channel link belongs to. */
export function platformOfUrl(url: string): StreamerPlatform {
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return 'other';
  }
  const is = (d: string) => host === d || host.endsWith(`.${d}`);
  if (is('twitch.tv')) return 'twitch';
  return is('youtube.com') || is('youtu.be') ? 'youtube' : 'other';
}

/** The invitation address: `<origin></lang>/streamer/<code>`. */
export function streamerInviteLink(origin: string, locale: 'uk' | 'en' | 'es' | 'fr', code: string): string {
  return `${origin.replace(/\/+$/, '')}${locale === 'en' ? '' : `/${locale}`}/streamer/${code}`;
}

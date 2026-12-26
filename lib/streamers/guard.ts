/**
 * Охоронці відповідей домену «Стрімери» для адаптера `http` (без zod у пакеті сайту). Довідник
 * перевіряє спільний охоронець контрактів (`isStreamerDirectory`), той самий, що й на межі Cloudflare.
 */
import {
  isStreamerDirectory,
  normalizeChannelUrl,
  STREAMER_INVITE_STATUSES,
  STREAMER_PLATFORMS,
  type MyStreamer,
  type StreamerChannel,
  type StreamerClaimResult,
  type StreamerDirectory,
  type StreamerInvitePublic,
} from '@time2fest/contracts';

type Raw = Record<string, unknown>;
const obj = (x: unknown): Raw | null => (typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Raw) : null);
const text = (x: unknown): x is string => typeof x === 'string' && x !== '';

/** Картинка - лише власна адреса сайту. */
const avatarOf = (x: unknown): string | undefined => (text(x) && x.startsWith('/api/streamers/avatar/') ? x : undefined);

/** Канал - лише з посиланням `https`, яке прийняв би й сервер. */
export function parseChannel(x: unknown): StreamerChannel | null {
  const c = obj(x);
  if (!c || !text(c.name)) return null;
  const url = normalizeChannelUrl(c.url);
  const platform = STREAMER_PLATFORMS.find((p) => p === c.platform);
  return url && platform ? { name: c.name, url, platform } : null;
}

export const parseDirectory = (x: unknown): StreamerDirectory | null => (isStreamerDirectory(x) ? (x as StreamerDirectory) : null);

export function parseMyStreamer(x: unknown): MyStreamer | null {
  const m = obj(x);
  if (!m || (m.source !== 'purchase' && m.source !== 'invite')) return null;
  return { source: m.source, channel: parseChannel(m.channel), avatar: avatarOf(m.avatar) ?? null, hidden: m.hidden === true };
}

export function parseInvite(x: unknown): StreamerInvitePublic | null {
  const i = obj(x);
  const status = STREAMER_INVITE_STATUSES.find((s) => s === i?.status);
  if (!i || !status || typeof i.nick !== 'string') return null;
  return { status, nick: i.nick, ...(text(i.channelName) ? { channelName: i.channelName } : {}), mine: i.mine === true, ...(i.origin === 'application' ? { origin: 'application' } : {}) };
}

export function parseInviteClaim(x: unknown): StreamerClaimResult | null {
  const c = obj(x);
  return c?.status === 'activated' && typeof c.nickApplied === 'boolean' ? { status: 'activated', nickApplied: c.nickApplied } : null;
}

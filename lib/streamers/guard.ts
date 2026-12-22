/**
 * Охоронці відповідей домену «Стрімери» для адаптера `http` (без zod у пакеті сайту). Рядок довідника, який не вдалося
 * прочитати, пропускаємо, а решту показуємо: одна дивна картка не має лишити чат без усіх інших.
 */
import {
  normalizeChannelUrl,
  STREAMER_INVITE_STATUSES,
  STREAMER_PLATFORMS,
  type MyStreamer,
  type StreamerChannel,
  type StreamerClaimResult,
  type StreamerDirectory,
  type StreamerInvitePublic,
  type StreamerPublic,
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

function parseStreamer(x: unknown): StreamerPublic | null {
  const s = obj(x);
  if (!s || !text(s.authorId) || !text(s.nick) || !text(s.flagCode)) return null;
  const avatar = avatarOf(s.avatar);
  const channel = parseChannel(s.channel);
  return { authorId: s.authorId, nick: s.nick, flagCode: s.flagCode, ...(avatar ? { avatar } : {}), ...(channel ? { channel } : {}), online: s.online === true };
}

function parseProduct(x: unknown): StreamerDirectory['product'] {
  const p = obj(x);
  const price = obj(p?.price);
  if (!p || !price || typeof price.amount !== 'number' || !(price.amount > 0) || price.currency !== 'USD') return undefined;
  if (typeof p.priceVersion !== 'number') return undefined;
  return { price: { amount: price.amount, currency: price.currency }, priceVersion: p.priceVersion };
}

export function parseDirectory(x: unknown): StreamerDirectory | null {
  const d = obj(x);
  if (!d || typeof d.at !== 'number' || !Array.isArray(d.streamers)) return null;
  const product = parseProduct(d.product);
  return { at: d.at, streamers: d.streamers.map(parseStreamer).filter((s): s is StreamerPublic => s !== null), ...(product ? { product } : {}) };
}

export function parseMyStreamer(x: unknown): MyStreamer | null {
  const m = obj(x);
  if (!m || (m.source !== 'purchase' && m.source !== 'invite')) return null;
  return { source: m.source, channel: parseChannel(m.channel), avatar: avatarOf(m.avatar) ?? null, hidden: m.hidden === true };
}

export function parseInvite(x: unknown): StreamerInvitePublic | null {
  const i = obj(x);
  const status = STREAMER_INVITE_STATUSES.find((s) => s === i?.status);
  if (!i || !status || typeof i.nick !== 'string') return null;
  return { status, nick: i.nick, ...(text(i.channelName) ? { channelName: i.channelName } : {}), mine: i.mine === true };
}

export function parseInviteClaim(x: unknown): StreamerClaimResult | null {
  const c = obj(x);
  return c?.status === 'activated' && typeof c.nickApplied === 'boolean' ? { status: 'activated', nickApplied: c.nickApplied } : null;
}

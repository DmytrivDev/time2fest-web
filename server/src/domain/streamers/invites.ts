/**
 * Invitation rules (SPEC-27 [С7], AC-10), ring 1 - pure: the rows of an import file, the key of a channel address and
 * the public status of an invitation.
 */
import {
  CHANNEL_NAME_MAX,
  STREAMER_PLATFORMS,
  normalizeChannelUrl,
  platformOfUrl,
  type StreamerInviteStatus,
  type StreamerPlatform,
} from '@time2fest/contracts';
import { NICK_MAX, validateNick } from '@time2fest/rules/text';
import { cleanGiftText } from '../gifts/text';
import { parseCsv } from './csv';

export const INVITE_COLUMNS = ['nick', 'platform', 'channel_name', 'channel_url', 'locale'] as const;
export const INVITE_LOCALES = ['uk', 'en', 'es', 'fr'] as const;
export type InviteLocale = (typeof INVITE_LOCALES)[number];
/** Longest accepted nick of an invitation (the wire limit); one over the site's nick limit is greeted but not applied. */
const INVITE_NICK_MAX = 64;
export const INVITE_ROWS_MAX = 5_000;

export interface InviteInput {
  nick: string;
  platform: StreamerPlatform;
  channelName: string;
  channelUrl: string;
  locale: InviteLocale;
}

export interface InviteFile {
  rows: InviteInput[];
  /** `line N: reason` - no personal data, only the row number. */
  errors: string[];
  warnings: string[];
}

/**
 * One key per channel: `www.`/`m.` and a trailing slash do not make another channel; Twitch and `/@handle` addresses are
 * case-insensitive.
 */
export function channelKeyOf(url: string): string {
  const u = new URL(url);
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, '');
  const path = u.pathname.replace(/\/+$/, '');
  const same = host === 'twitch.tv' || path.startsWith('/@');
  return `${host}${same ? path.toLowerCase() : path}${same ? '' : u.search}`;
}

function rowOf(raw: Record<string, unknown>): { row: InviteInput; warning?: string } | { error: string } {
  const cell = (k: (typeof INVITE_COLUMNS)[number]): string => (typeof raw[k] === 'string' ? (raw[k] as string).trim() : '');
  const nick = cleanGiftText(cell('nick'), INVITE_NICK_MAX + 1);
  if (nick === '') return { error: 'nick is empty' };
  if (nick.length > INVITE_NICK_MAX) return { error: `nick is longer than ${INVITE_NICK_MAX}` };
  const channelUrl = normalizeChannelUrl(cell('channel_url'));
  if (channelUrl === null) return { error: 'channel_url is not an https address' };
  const channelName = cleanGiftText(cell('channel_name') || nick, CHANNEL_NAME_MAX + 1);
  if (channelName.length > CHANNEL_NAME_MAX) return { error: `channel_name is longer than ${CHANNEL_NAME_MAX}` };
  const platform = cell('platform').toLowerCase() || platformOfUrl(channelUrl);
  if (!(STREAMER_PLATFORMS as readonly string[]).includes(platform)) return { error: 'platform must be twitch, youtube or other' };
  const locale = cell('locale').toLowerCase() || 'en';
  if (!(INVITE_LOCALES as readonly string[]).includes(locale)) return { error: 'locale must be uk, en, es or fr' };
  const row: InviteInput = { nick, platform: platform as StreamerPlatform, channelName, channelUrl, locale: locale as InviteLocale };
  return validateNick(nick) === null ? { row } : { row, warning: `nick does not fit the site rules (2-${NICK_MAX} characters, no links or service words): it will not be set` };
}

/** Reads a CSV (with a header) or a JSON array of objects with the same keys. `null` - the file itself is unreadable. */
export function parseInviteFile(text: string): InviteFile | null {
  const records: { line: number; raw: Record<string, unknown> }[] = [];
  if (/^\ufeff?\s*\[/.test(text)) {
    let list: unknown;
    try {
      list = JSON.parse(text.replace(/^\ufeff/, ''));
    } catch {
      return null;
    }
    if (!Array.isArray(list)) return null;
    list.forEach((raw, i) => records.push({ line: i + 1, raw: typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {} }));
  } else {
    const rows = parseCsv(text);
    const header = rows?.[0]?.map((c) => c.trim().toLowerCase());
    if (!rows || !header || !header.includes('nick') || !header.includes('channel_url')) return null;
    rows.slice(1).forEach((cells, i) => records.push({ line: i + 2, raw: Object.fromEntries(header.map((h, k) => [h, cells[k] ?? ''])) }));
  }
  if (records.length > INVITE_ROWS_MAX) return null;
  const out: InviteFile = { rows: [], errors: [], warnings: [] };
  const seen = new Set<string>();
  for (const { line, raw } of records) {
    const r = rowOf(raw);
    if ('error' in r) {
      out.errors.push(`line ${line}: ${r.error}`);
      continue;
    }
    const key = channelKeyOf(r.row.channelUrl);
    if (seen.has(key)) {
      out.errors.push(`line ${line}: the same channel is already in the file`);
      continue;
    }
    seen.add(key);
    if (r.warning !== undefined) out.warnings.push(`line ${line}: ${r.warning}`);
    out.rows.push(r.row);
  }
  return out;
}

/** `used` and `revoked` win over `expired`; expired = the season of the invitation is over. */
export function inviteStatus(invite: { usedAt: number | null; revokedAt: number | null; season: string }, openSeason: string): StreamerInviteStatus {
  if (invite.revokedAt !== null) return 'revoked';
  if (invite.usedAt !== null) return 'used';
  return invite.season < openSeason ? 'expired' : 'ready';
}

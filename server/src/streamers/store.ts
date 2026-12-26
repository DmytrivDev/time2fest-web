/**
 * Streamer storage (SPEC-27), ring 3 - raw SQL over the rights pool (tables of `20261223_010000_streamer_pass`).
 * Nothing here logs: codes, links and account ids never reach a log line (NFR-1).
 */
import { createHash } from 'node:crypto';
import type { AvatarType, StreamerChannel, StreamerPlatform } from '@time2fest/contracts';
import { STREAMER_DIRECTORY_MAX } from '@time2fest/contracts';
import { channelKeyOf, type InviteInput, type InviteLocale } from '../domain/streamers/invites';
import { nickKey } from '../domain/rights/nick';
import type { RightsQuery } from '../rights/ports';

export type StreamerSource = 'purchase' | 'invite';

export interface StreamerRow {
  accountId: string;
  season: string;
  source: StreamerSource;
  grantRef: string;
  channel: StreamerChannel | null;
  hidden: boolean;
  createdAt: number;
  revokedAt: number | null;
  avatarId: string | null;
}

export interface DirectoryRow {
  accountId: string;
  authorId: string | null;
  nick: string;
  flagCode: string | null;
  avatarId: string | null;
  channel: StreamerChannel | null;
}

export interface AvatarRow {
  accountId: string;
  type: AvatarType;
  bytes: Buffer;
  /** Shown to everybody: the streamer is active and not hidden. */
  visible: boolean;
}

export type InviteOrigin = 'gift' | 'application';

export interface InviteRow {
  id: string;
  code: string;
  season: string;
  nick: string;
  channel: StreamerChannel | null;
  locale: InviteLocale;
  createdAt: number;
  usedAt: number | null;
  usedBy: string | null;
  revokedAt: number | null;
  erasedAt: number | null;
  /** 'application' - approved after an application from `/apply/`; 'gift' - every other invitation. */
  origin: InviteOrigin;
  /** The first time the invitation page asked for the code, and how many times it did. */
  openedAt: number | null;
  opens: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: string): boolean => UUID.test(v);
type Raw = Record<string, unknown>;
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const str = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

const channelOf = (r: Raw): StreamerChannel | null =>
  r.channel_name === null || r.channel_url === null || r.channel_name === undefined
    ? null
    : { name: String(r.channel_name), url: String(r.channel_url), platform: String(r.channel_platform) as StreamerPlatform };

const streamerOf = (r: Raw): StreamerRow => ({
  accountId: String(r.account_id),
  season: String(r.season),
  source: r.source as StreamerSource,
  grantRef: String(r.grant_ref),
  channel: channelOf(r),
  hidden: r.hidden === true,
  createdAt: Number(r.created_at),
  revokedAt: num(r.revoked_at),
  avatarId: str(r.avatar_id),
});

const inviteOf = (r: Raw): InviteRow => ({
  id: String(r.id),
  code: String(r.code),
  season: String(r.season),
  nick: String(r.nick),
  channel: channelOf(r),
  locale: r.locale as InviteLocale,
  createdAt: Number(r.created_at),
  usedAt: num(r.used_at),
  usedBy: str(r.used_by),
  revokedAt: num(r.revoked_at),
  erasedAt: num(r.erased_at),
  origin: r.origin === 'application' ? 'application' : 'gift',
  openedAt: num(r.opened_at),
  opens: Number(r.opens ?? 0),
});

const S = `s.account_id::text AS account_id, s.season, s.source, s.grant_ref, s.channel_name, s.channel_url, s.channel_platform, s.hidden, s.created_at, s.revoked_at,
  (SELECT a.id FROM streamer_avatars a WHERE a.account_id = s.account_id) AS avatar_id`;
const I = `id::text AS id, code, season, nick, channel_name, channel_url, channel_platform, locale, created_at, used_at, used_by::text AS used_by, revoked_at, erased_at, origin, opened_at, opens`;

export interface ActivateInput {
  accountId: string;
  season: string;
  /** The earliest open season: an older row is not active any more. */
  openSeason: string;
  source: StreamerSource;
  grantRef: string;
  channel: StreamerChannel | null;
  at: number;
}

const channelKeyHash = (url: string): string => createHash('sha256').update(channelKeyOf(url)).digest('hex');

export const streamersStore = {
  async byAccount(q: RightsQuery, accountId: string): Promise<StreamerRow | null> {
    if (!isUuid(accountId)) return null;
    const r = await q.query(`SELECT ${S} FROM streamers s WHERE s.account_id = $1::uuid`, [accountId]);
    return r.rows[0] === undefined ? null : streamerOf(r.rows[0]);
  },

  /**
   * One upsert decides: a new row, or an inactive one taken over by ANOTHER grant. `false` - nothing changed (active
   * already, or this very grant was revoked before: a late webhook never brings a refunded tier back).
   * The channel and the operator's `hidden` survive a new grant.
   */
  async activate(q: RightsQuery, i: ActivateInput): Promise<boolean> {
    const r = await q.query(
      `INSERT INTO streamers AS s (account_id, season, source, grant_ref, channel_name, channel_url, channel_platform, created_at, updated_at)
       VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $8)
       ON CONFLICT (account_id) DO UPDATE SET season = EXCLUDED.season, source = EXCLUDED.source, grant_ref = EXCLUDED.grant_ref,
         channel_name = COALESCE(s.channel_name, EXCLUDED.channel_name), channel_url = COALESCE(s.channel_url, EXCLUDED.channel_url),
         channel_platform = COALESCE(s.channel_platform, EXCLUDED.channel_platform),
         created_at = EXCLUDED.created_at, updated_at = EXCLUDED.updated_at, revoked_at = NULL
       WHERE s.grant_ref <> EXCLUDED.grant_ref AND (s.revoked_at IS NOT NULL OR s.season < $9)`,
      [i.accountId, i.season, i.source, i.grantRef, i.channel?.name ?? null, i.channel?.url ?? null, i.channel?.platform ?? null, i.at, i.openSeason],
    );
    return r.rowCount > 0;
  },

  /** Takes the tier of `grantRef` away; the account that had it, or `null`. */
  async deactivate(q: RightsQuery, grantRef: string, at: number): Promise<string | null> {
    const r = await q.query<{ account_id: string }>(
      `UPDATE streamers SET revoked_at = $2, updated_at = $2 WHERE grant_ref = $1 AND revoked_at IS NULL RETURNING account_id::text AS account_id`,
      [grantRef, at],
    );
    return r.rows[0]?.account_id ?? null;
  },

  async setChannel(q: RightsQuery, accountId: string, channel: StreamerChannel | null, at: number): Promise<void> {
    await q.query(`UPDATE streamers SET channel_name = $2, channel_url = $3, channel_platform = $4, updated_at = $5 WHERE account_id = $1::uuid`, [
      accountId,
      channel?.name ?? null,
      channel?.url ?? null,
      channel?.platform ?? null,
      at,
    ]);
  },

  async setHidden(q: RightsQuery, accountId: string, hidden: boolean, at: number): Promise<void> {
    await q.query(`UPDATE streamers SET hidden = $2, updated_at = $3 WHERE account_id = $1::uuid`, [accountId, hidden, at]);
  },

  /** The account behind a public nick, or `null`. */
  async accountOfNick(q: RightsQuery, nick: string): Promise<string | null> {
    const r = await q.query<{ account_id: string }>(
      `SELECT s.account_id::text AS account_id FROM profiles p JOIN streamers s ON s.account_id::text = p.subject_id WHERE p.nick_key = $1`,
      [nickKey(nick)],
    );
    return r.rows[0]?.account_id ?? null;
  },

  /** Active, not hidden, with a nick, not a banned account: one query, no per-row reads. */
  async directory(q: RightsQuery, openSeason: string): Promise<DirectoryRow[]> {
    const r = await q.query(
      `SELECT s.account_id::text AS account_id, i.author_id, p.nick, p.flag_code, a.id AS avatar_id, s.channel_name, s.channel_url, s.channel_platform
         FROM streamers s
         JOIN profiles p ON p.subject_id = s.account_id::text
         LEFT JOIN author_ids i ON i.subject_id = p.subject_id
         LEFT JOIN streamer_avatars a ON a.account_id = s.account_id
        WHERE s.revoked_at IS NULL AND NOT s.hidden AND s.season >= $1 AND p.nick IS NOT NULL AND p.nick <> ''
          AND NOT EXISTS (SELECT 1 FROM bans b WHERE b.kind = 'account' AND b.subject_id = p.subject_id)
        ORDER BY s.created_at, s.account_id LIMIT $2`,
      [openSeason, STREAMER_DIRECTORY_MAX],
    );
    return r.rows.map((x) => ({
      accountId: String(x.account_id),
      authorId: str(x.author_id),
      nick: String(x.nick),
      flagCode: str(x.flag_code),
      avatarId: str(x.avatar_id),
      channel: channelOf(x),
    }));
  },

  /** Creates the missing public author ids of many subjects in one statement; returns the stored ones. */
  async ensureAuthorIds(q: RightsQuery, subjects: readonly string[], makeId: () => string, at: number): Promise<Map<string, string>> {
    if (subjects.length === 0) return new Map();
    await q.query(
      `INSERT INTO author_ids (subject_id, author_id, created_at) SELECT x.s, x.a, $3::bigint FROM unnest($1::text[], $2::text[]) AS x(s, a) ON CONFLICT DO NOTHING`,
      [subjects, subjects.map(() => makeId()), at],
    );
    const r = await q.query<{ subject_id: string; author_id: string }>(`SELECT subject_id, author_id FROM author_ids WHERE subject_id = ANY($1::text[])`, [subjects]);
    return new Map(r.rows.map((x) => [x.subject_id, x.author_id]));
  },

  /** One current picture per account: the old row (and its address) is gone in the same statement. */
  async putAvatar(q: RightsQuery, a: { accountId: string; id: string; type: AvatarType; width: number; height: number; bytes: Buffer; at: number }): Promise<void> {
    await q.query(
      `INSERT INTO streamer_avatars (account_id, id, content_type, width, height, bytes, created_at) VALUES ($1::uuid, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (account_id) DO UPDATE SET id = EXCLUDED.id, content_type = EXCLUDED.content_type, width = EXCLUDED.width,
         height = EXCLUDED.height, bytes = EXCLUDED.bytes, created_at = EXCLUDED.created_at`,
      [a.accountId, a.id, a.type, a.width, a.height, a.bytes, a.at],
    );
  },

  async removeAvatar(q: RightsQuery, accountId: string): Promise<boolean> {
    return (await q.query(`DELETE FROM streamer_avatars WHERE account_id = $1::uuid`, [accountId])).rowCount > 0;
  },

  async avatarById(q: RightsQuery, id: string, openSeason: string): Promise<AvatarRow | null> {
    const r = await q.query<Raw>(
      `SELECT a.account_id::text AS account_id, a.content_type, a.bytes,
              (NOT s.hidden AND NOT EXISTS (SELECT 1 FROM bans b WHERE b.kind = 'account' AND b.subject_id = s.account_id::text)) AS visible
         FROM streamer_avatars a JOIN streamers s ON s.account_id = a.account_id
        WHERE a.id = $1 AND s.revoked_at IS NULL AND s.season >= $2`,
      [id, openSeason],
    );
    const x = r.rows[0];
    return x === undefined ? null : { accountId: String(x.account_id), type: x.content_type as AvatarType, bytes: x.bytes as Buffer, visible: x.visible === true };
  },

  // --- invitations ---

  async inviteByCode(q: RightsQuery, code: string): Promise<InviteRow | null> {
    const r = await q.query(`SELECT ${I} FROM streamer_invites WHERE code = $1 AND erased_at IS NULL`, [code]);
    return r.rows[0] === undefined ? null : inviteOf(r.rows[0]);
  },

  /** The race is decided here: one conditional UPDATE (AC-12). `null` - somebody was first, or it is not usable. */
  async claimInvite(q: RightsQuery, id: string, accountId: string, at: number): Promise<InviteRow | null> {
    const r = await q.query(
      `UPDATE streamer_invites SET used_at = $3, used_by = $2::uuid WHERE id = $1::uuid AND used_at IS NULL AND revoked_at IS NULL AND erased_at IS NULL RETURNING ${I}`,
      [id, accountId, at],
    );
    return r.rows[0] === undefined ? null : inviteOf(r.rows[0]);
  },

  /** Gives a claimed code back (the account became a streamer another way meanwhile). */
  async releaseInvite(q: RightsQuery, id: string, accountId: string): Promise<void> {
    await q.query(`UPDATE streamer_invites SET used_at = NULL, used_by = NULL WHERE id = $1::uuid AND used_by = $2::uuid`, [id, accountId]);
  },

  async markInviteOpened(q: RightsQuery, id: string, at: number): Promise<void> {
    await q.query(`UPDATE streamer_invites SET opened_at = COALESCE(opened_at, $2), opens = opens + 1 WHERE id = $1::uuid`, [id, at]);
  },

  async revokeInvite(q: RightsQuery, id: string, at: number): Promise<void> {
    if (isUuid(id)) await q.query(`UPDATE streamer_invites SET revoked_at = COALESCE(revoked_at, $2) WHERE id = $1::uuid`, [id, at]);
  },

  /** The stored invitation of the row's channel in `season`, if any. */
  async inviteOfChannel(q: RightsQuery, season: string, channelUrl: string): Promise<InviteRow | null> {
    const r = await q.query(`SELECT ${I} FROM streamer_invites WHERE season = $1 AND channel_key = $2`, [season, channelKeyHash(channelUrl)]);
    return r.rows[0] === undefined ? null : inviteOf(r.rows[0]);
  },

  /** `null` - the channel (or, extremely rarely, the code) already exists. */
  async insertInvite(q: RightsQuery, i: InviteInput & { id: string; code: string; season: string; at: number; origin?: InviteOrigin }): Promise<InviteRow | null> {
    const r = await q.query(
      `INSERT INTO streamer_invites (id, code, season, channel_key, nick, channel_name, channel_url, channel_platform, locale, created_at, origin)
       VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) ON CONFLICT DO NOTHING RETURNING ${I}`,
      [i.id, i.code, i.season, channelKeyHash(i.channelUrl), i.nick, i.channelName, i.channelUrl, i.platform, i.locale, i.at, i.origin ?? 'gift'],
    );
    return r.rows[0] === undefined ? null : inviteOf(r.rows[0]);
  },

  /** An application's data are erased: its unused code goes too (a used one belongs to the account that used it). */
  async dropUnusedApplicationInvite(q: RightsQuery, id: string): Promise<void> {
    if (isUuid(id)) await q.query(`DELETE FROM streamer_invites WHERE id = $1::uuid AND origin = 'application' AND used_at IS NULL`, [id]);
  },

  async invites(q: RightsQuery): Promise<InviteRow[]> {
    return (await q.query(`SELECT ${I} FROM streamer_invites WHERE erased_at IS NULL ORDER BY created_at, nick, id`)).rows.map(inviteOf);
  },
};

export type StreamersStore = typeof streamersStore;

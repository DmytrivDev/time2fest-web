/**
 * Subject data of streamers (SPEC-27 AC-15): the row `streamers` of `registries/subjectData.ts`.
 * - export: the tier (source, season, dates), the channel, the picture (base64) and the used invitations - never a code
 *   (a bearer secret).
 * - erase / anonymise: the tier row and the picture are deleted; a used invitation loses the account, the nick and the
 *   channel and keeps only the code, the dates and the one-way `channel_key` (so a repeated import makes no new code).
 * The «on the site» mark in Redis (account id + last beat) lives at most 150 s.
 */
import type { SubjectDataHandler } from '../platform/subjectData';
import type { RightsDb } from '../rights/ports';
import { isUuid } from './store';

export const STREAMERS_CAPABILITY = 'streamers';

const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
type Raw = Record<string, unknown>;
const channelOf = (r: Raw) => (r.channel_url === null ? null : { name: r.channel_name, url: r.channel_url, platform: r.channel_platform });

async function exportOf(db: RightsDb, subjectId: string) {
  if (!isUuid(subjectId)) return { streamer: null, picture: null, invitations: [] };
  const s = (await db.query<Raw>(`SELECT season, source, channel_name, channel_url, channel_platform, hidden, created_at, revoked_at FROM streamers WHERE account_id = $1::uuid`, [subjectId])).rows[0];
  const a = (await db.query<Raw>(`SELECT content_type, width, height, bytes, created_at FROM streamer_avatars WHERE account_id = $1::uuid`, [subjectId])).rows[0];
  const i = await db.query<Raw>(`SELECT nick, channel_name, channel_url, channel_platform, locale, created_at, used_at FROM streamer_invites WHERE used_by = $1::uuid ORDER BY used_at, id`, [subjectId]);
  return {
    streamer:
      s === undefined
        ? null
        : { source: s.source, season: s.season, channel: channelOf(s), hidden: s.hidden, activatedAt: n(s.created_at), revokedAt: n(s.revoked_at) },
    picture:
      a === undefined ? null : { contentType: a.content_type, width: a.width, height: a.height, uploadedAt: n(a.created_at), base64: Buffer.from(a.bytes as Uint8Array).toString('base64') },
    invitations: i.rows.map((r) => ({ nick: r.nick, channel: channelOf(r), locale: r.locale, createdAt: n(r.created_at), activatedAt: n(r.used_at) })),
  };
}

async function eraseOf(db: RightsDb, subjectId: string, now: number) {
  if (!isUuid(subjectId)) return { streamers: 0, pictures: 0, invitations: 0 };
  return db.tx(async (q) => {
    const pictures = await q.query(`DELETE FROM streamer_avatars WHERE account_id = $1::uuid`, [subjectId]);
    const streamers = await q.query(`DELETE FROM streamers WHERE account_id = $1::uuid`, [subjectId]);
    const invitations = await q.query(
      `UPDATE streamer_invites SET used_by = NULL, nick = '', channel_name = NULL, channel_url = NULL, channel_platform = NULL, erased_at = COALESCE(erased_at, $2)
        WHERE used_by = $1::uuid`,
      [subjectId, now],
    );
    return { streamers: streamers.rowCount, pictures: pictures.rowCount, invitations: invitations.rowCount };
  });
}

export function createStreamersSubjectData(db: () => Promise<RightsDb>, now: () => number): SubjectDataHandler {
  return {
    capability: STREAMERS_CAPABILITY,
    async export(subjectId) {
      return exportOf(await db(), subjectId);
    },
    async erase(subjectId) {
      return eraseOf(await db(), subjectId, now());
    },
    async anonymise(subjectId) {
      return eraseOf(await db(), subjectId, now());
    },
  };
}

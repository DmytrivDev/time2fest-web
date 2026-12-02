/**
 * SPEC-19 notifications storage (W7, P-2): raw SQL over the rights pool. Rows are never trimmed: the primary key
 * `(subject, key)` is the tombstone that stops a key beyond the newest 60 from coming back (AC-9); `list` returns the
 * newest 60. A suppressed item writes nothing.
 */
import { DEFAULT_NOTIF_SETTINGS } from '@time2fest/contracts';
import type { Notif, NotifKind, NotifParams, NotifSettings } from '@time2fest/contracts';
import { mergeSettings } from '../domain/notifications/merge';
import type { RightsDb, RightsQuery } from '../rights/ports';
import type { NewNotif, NotificationsStore, NotifExport } from './ports';

const CHUNK = 1_000;

type Row = {
  key: string;
  kind: NotifKind;
  params: NotifParams;
  href: string;
  flag: string | null;
  created_at: string;
  read_at: string | null;
};

function toNotif(r: Row): Notif {
  return {
    id: r.key,
    kind: r.kind,
    params: r.params,
    href: r.href,
    createdAt: Number(r.created_at),
    read: r.read_at !== null,
    ...(r.flag !== null ? { flag: r.flag } : {}),
  } as Notif;
}

const COLS = 'key, kind, params, href, flag, created_at::text AS created_at, read_at::text AS read_at';

function settingsOf(raw: { enabled: boolean; kinds: Record<string, boolean> }): NotifSettings {
  return { enabled: raw.enabled, kinds: { ...DEFAULT_NOTIF_SETTINGS.kinds, ...raw.kinds } } as NotifSettings;
}

async function settingsRow(q: RightsQuery, subject: string): Promise<NotifSettings | null> {
  const res = await q.query<{ enabled: boolean; kinds: Record<string, boolean> }>('SELECT enabled, kinds FROM notif_settings WHERE subject = $1', [subject]);
  const row = res.rows[0];
  return row ? settingsOf(row) : null;
}

async function upsertSettings(q: RightsQuery, subject: string, s: NotifSettings, now: number): Promise<void> {
  await q.query(
    `INSERT INTO notif_settings (subject, enabled, kinds, updated_at) VALUES ($1, $2, $3::jsonb, $4)
     ON CONFLICT (subject) DO UPDATE SET enabled = EXCLUDED.enabled, kinds = EXCLUDED.kinds, updated_at = EXCLUDED.updated_at`,
    [subject, s.enabled, JSON.stringify(s.kinds), now],
  );
}

export function createNotificationsStore(db: () => Promise<RightsDb>): NotificationsStore {
  return {
    async insertIfAbsent(subject, item: NewNotif) {
      const res = await (await db()).query(
        `INSERT INTO notifications (subject, key, kind, season, params, href, flag, created_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8) ON CONFLICT (subject, key) DO NOTHING RETURNING key`,
        [subject, item.id, item.kind, item.season, JSON.stringify(item.params), item.href, item.flag ?? null, item.createdAt],
      );
      return (res.rowCount ?? 0) > 0;
    },

    async createMany(rows) {
      const inserted: { subject: string; id: string }[] = [];
      const q = await db();
      for (let i = 0; i < rows.length; i += CHUNK) {
        const part = rows.slice(i, i + CHUNK);
        const res = await q.query<{ subject: string; key: string }>(
          `INSERT INTO notifications (subject, key, kind, season, params, href, flag, created_at)
           SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::jsonb[], $6::text[], $7::text[], $8::bigint[])
           ON CONFLICT (subject, key) DO NOTHING RETURNING subject, key`,
          [
            part.map((r) => r.subject),
            part.map((r) => r.item.id),
            part.map((r) => r.item.kind),
            part.map((r) => r.item.season),
            part.map((r) => JSON.stringify(r.item.params)),
            part.map((r) => r.item.href),
            part.map((r) => r.item.flag ?? null),
            part.map((r) => r.item.createdAt),
          ],
        );
        for (const r of res.rows) inserted.push({ subject: r.subject, id: r.key });
      }
      return inserted;
    },

    async list(subject, max) {
      const res = await (await db()).query<Row>(
        `SELECT ${COLS} FROM notifications WHERE subject = $1 ORDER BY created_at DESC, key ASC LIMIT $2`,
        [subject, max],
      );
      return res.rows.map(toNotif);
    },

    async markRead(subject, target, now) {
      const q = await db();
      const res =
        target === 'all'
          ? await q.query<{ key: string }>('UPDATE notifications SET read_at = $2 WHERE subject = $1 AND read_at IS NULL RETURNING key', [subject, now])
          : await q.query<{ key: string }>(
              'UPDATE notifications SET read_at = $3 WHERE subject = $1 AND key = ANY($2::text[]) AND read_at IS NULL RETURNING key',
              [subject, [...target.ids], now],
            );
      return res.rows.map((r) => r.key);
    },

    async getSettings(subject) {
      return settingsRow(await db(), subject);
    },

    async putSettings(subject, settings, now) {
      await upsertSettings(await db(), subject, settings, now);
    },

    async mergeInto(from, to, now) {
      if (from === to) return 0;
      return (await db()).tx(async (q) => {
        const moved = await q.query(
          `INSERT INTO notifications (subject, key, kind, season, params, href, flag, created_at, read_at)
           SELECT $2, key, kind, season, params, href, flag, created_at, read_at FROM notifications WHERE subject = $1
           ON CONFLICT (subject, key) DO UPDATE SET read_at = COALESCE(notifications.read_at, EXCLUDED.read_at)`,
          [from, to],
        );
        await q.query('DELETE FROM notifications WHERE subject = $1', [from]);
        const guest = await settingsRow(q, from);
        if (guest !== null) {
          const merged = mergeSettings((await settingsRow(q, to)) ?? DEFAULT_NOTIF_SETTINGS, guest);
          await upsertSettings(q, to, merged, now);
          await q.query('DELETE FROM notif_settings WHERE subject = $1', [from]);
        }
        return moved.rowCount ?? 0;
      });
    },

    async exportFor(subject): Promise<NotifExport> {
      const q = await db();
      const items = await q.query<Row>(`SELECT ${COLS} FROM notifications WHERE subject = $1 ORDER BY created_at DESC, key ASC`, [subject]);
      return { items: items.rows.map(toNotif), settings: await settingsRow(q, subject) };
    },

    async eraseFor(subject) {
      return (await db()).tx(async (q) => {
        const items = await q.query('DELETE FROM notifications WHERE subject = $1', [subject]);
        const settings = await q.query('DELETE FROM notif_settings WHERE subject = $1', [subject]);
        return { items: items.rowCount ?? 0, settings: settings.rowCount ?? 0 };
      });
    },
  };
}

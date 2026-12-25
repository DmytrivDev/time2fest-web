import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// The stream search with modes (SPEC-21b, owner decision 2026-12-25).
// - `admin_settings.streams_mode`: auto | review | off (checked in the domain); never set = review.
// - `stream_channels.event_ids`, `title_match`: the place of a channel and the camera of a webcam channel.
// - `stream_candidates.title` (a YouTube field, cleared with the others) and `auto_published`.
// Expand-only (check 9): five columns the previous image never reads. Check 8: no backfill needed.

export const UP_SQL = `
  ALTER TABLE "admin_settings" ADD COLUMN IF NOT EXISTS "streams_mode" varchar DEFAULT 'review';
  ALTER TABLE "stream_channels" ADD COLUMN IF NOT EXISTS "event_ids" jsonb;
  ALTER TABLE "stream_channels" ADD COLUMN IF NOT EXISTS "title_match" varchar;
  ALTER TABLE "stream_candidates" ADD COLUMN IF NOT EXISTS "title" varchar;
  ALTER TABLE "stream_candidates" ADD COLUMN IF NOT EXISTS "auto_published" boolean DEFAULT false;`

export const DOWN_SQL = `
  ALTER TABLE "stream_candidates" DROP COLUMN IF EXISTS "auto_published";
  ALTER TABLE "stream_candidates" DROP COLUMN IF EXISTS "title";
  ALTER TABLE "stream_channels" DROP COLUMN IF EXISTS "title_match";
  ALTER TABLE "stream_channels" DROP COLUMN IF EXISTS "event_ids";
  ALTER TABLE "admin_settings" DROP COLUMN IF EXISTS "streams_mode";`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(DOWN_SQL))
}

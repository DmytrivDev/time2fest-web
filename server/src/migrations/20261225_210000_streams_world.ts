import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// The stream search over the whole world (SPEC-21b, owner decision 2026-12-25).
// - `stream_channels.push_asked_at`: when the YouTube push subscription was last asked for (thousands of channels
//   must not be subscribed again after every restart).
// - `stream_candidates.asked_at`: when the owner was asked about the video on the phone (one question per video).
// - `stream_candidates.review`: the judge's verdict, its claim and the owner's phone message; `channel_title` and
//   `started_at`: YouTube fields shown with the question.
// - `admin_settings.streams_decider`: who decides (`self` = the owner, `night` = a sure verdict acts by itself).
// Expand-only (check 9): columns the previous image never reads. Check 8: no backfill needed.

export const UP_SQL = `
  ALTER TABLE "stream_channels" ADD COLUMN IF NOT EXISTS "push_asked_at" timestamp(3) with time zone;
  ALTER TABLE "stream_candidates" ADD COLUMN IF NOT EXISTS "asked_at" timestamp(3) with time zone;
  ALTER TABLE "stream_candidates" ADD COLUMN IF NOT EXISTS "channel_title" varchar;
  ALTER TABLE "stream_candidates" ADD COLUMN IF NOT EXISTS "started_at" timestamp(3) with time zone;
  ALTER TABLE "stream_candidates" ADD COLUMN IF NOT EXISTS "review" jsonb;
  ALTER TABLE "admin_settings" ADD COLUMN IF NOT EXISTS "streams_decider" varchar DEFAULT 'self';`

export const DOWN_SQL = `
  ALTER TABLE "admin_settings" DROP COLUMN IF EXISTS "streams_decider";
  ALTER TABLE "stream_candidates" DROP COLUMN IF EXISTS "review";
  ALTER TABLE "stream_candidates" DROP COLUMN IF EXISTS "started_at";
  ALTER TABLE "stream_candidates" DROP COLUMN IF EXISTS "channel_title";
  ALTER TABLE "stream_candidates" DROP COLUMN IF EXISTS "asked_at";
  ALTER TABLE "stream_channels" DROP COLUMN IF EXISTS "push_asked_at";`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(DOWN_SQL))
}

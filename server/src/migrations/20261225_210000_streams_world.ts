import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// The stream search over the whole world (SPEC-21b, owner decision 2026-12-25).
// - `stream_channels.push_asked_at`: when the YouTube push subscription was last asked for (thousands of channels
//   must not be subscribed again after every restart).
// - `stream_candidates.asked_at`: when the owner was asked about the video on the phone (one question per video).
// Expand-only (check 9): two columns the previous image never reads. Check 8: no backfill needed.

export const UP_SQL = `
  ALTER TABLE "stream_channels" ADD COLUMN IF NOT EXISTS "push_asked_at" timestamp(3) with time zone;
  ALTER TABLE "stream_candidates" ADD COLUMN IF NOT EXISTS "asked_at" timestamp(3) with time zone;`

export const DOWN_SQL = `
  ALTER TABLE "stream_candidates" DROP COLUMN IF EXISTS "asked_at";
  ALTER TABLE "stream_channels" DROP COLUMN IF EXISTS "push_asked_at";`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(DOWN_SQL))
}

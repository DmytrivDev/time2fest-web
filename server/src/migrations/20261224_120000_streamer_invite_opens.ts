import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// How many invited streamers opened their link (owner decision 2026-12-24). No Payload schema change (the snapshot JSON is a
// copy of the previous one); raw SQL on the same connection, the named DDL deviation of SPEC-15 [П-1].
// - `opened_at`: the first time the invitation page asked for this code; `opens`: how many times. Nothing about the visitor.
// Expand-only (check 9): two columns the previous image never reads; the default fills them. Check 8: no backfill needed.

export const UP_SQL = `
  ALTER TABLE "streamer_invites" ADD COLUMN IF NOT EXISTS "opened_at" bigint;
  ALTER TABLE "streamer_invites" ADD COLUMN IF NOT EXISTS "opens" integer NOT NULL DEFAULT 0;`

export const DOWN_SQL = `
  ALTER TABLE "streamer_invites" DROP COLUMN IF EXISTS "opens";
  ALTER TABLE "streamer_invites" DROP COLUMN IF EXISTS "opened_at";`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(DOWN_SQL))
}

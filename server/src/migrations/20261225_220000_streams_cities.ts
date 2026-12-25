import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// The rank of waiting videos and the cities of one country (SPEC-21b, owner decision 2026-12-25).
// - `stream_candidates.viewers`: people watching at the last check (a YouTube field, cleared with the others).
// - `stream_candidates.city`, `stream_sources.city`: a city outside the catalog, its key and its name in four languages.
// Expand-only (check 9): columns the previous image never reads. Check 8: no backfill needed.

export const UP_SQL = `
  ALTER TABLE "stream_candidates" ADD COLUMN IF NOT EXISTS "viewers" numeric;
  ALTER TABLE "stream_candidates" ADD COLUMN IF NOT EXISTS "city" jsonb;
  ALTER TABLE "stream_sources" ADD COLUMN IF NOT EXISTS "city" jsonb;`

export const DOWN_SQL = `
  ALTER TABLE "stream_sources" DROP COLUMN IF EXISTS "city";
  ALTER TABLE "stream_candidates" DROP COLUMN IF EXISTS "city";
  ALTER TABLE "stream_candidates" DROP COLUMN IF EXISTS "viewers";`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(DOWN_SQL))
}

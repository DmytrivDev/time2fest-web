import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// Facebook lives in the chains (SPEC-21b): one more value of `stream_sources.platform`.
// Expand-only (check 9): the previous image reads an unknown platform as `none` and does not serve it. Check 8: no backfill.
// The new value is not used in this transaction, as Postgres requires.

export const UP_SQL = `
  ALTER TYPE "public"."enum_stream_sources_platform" ADD VALUE IF NOT EXISTS 'facebook';`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

/** Postgres cannot drop a value of an enum; the unused one does no harm. */
export async function down(_args: MigrateDownArgs): Promise<void> {}

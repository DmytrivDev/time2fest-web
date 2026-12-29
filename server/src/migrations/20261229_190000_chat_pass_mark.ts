import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// The mark below which the AI rejects a comment (owner decision 2026-12-29), 0 to 100, editable by the owner.
// Expand-only (check 9): a column the previous image never reads. Check 8: the default fills the stored row.

export const UP_SQL = `
  ALTER TABLE "chat_moderation_settings" ADD COLUMN IF NOT EXISTS "comment_pass_percent" numeric DEFAULT 50;`

export const DOWN_SQL = `
  ALTER TABLE "chat_moderation_settings" DROP COLUMN IF EXISTS "comment_pass_percent";`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(DOWN_SQL))
}

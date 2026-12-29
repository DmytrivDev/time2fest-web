import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// Quiet mode of the chat (owner decision 2026-12-29): the AI's score of how much a comment says, 0 to 100 (null = no
// score), and the mark below which quiet mode hides it, editable by the owner.
// Expand-only (check 9): columns the previous image never reads. Check 8: the default fills the stored row.

export const UP_SQL = `
  ALTER TABLE "chat_messages" ADD COLUMN IF NOT EXISTS "depth" smallint;
  ALTER TABLE "chat_moderation_settings" ADD COLUMN IF NOT EXISTS "quiet_pass_percent" numeric DEFAULT 30;`

export const DOWN_SQL = `
  ALTER TABLE "chat_moderation_settings" DROP COLUMN IF EXISTS "quiet_pass_percent";
  ALTER TABLE "chat_messages" DROP COLUMN IF EXISTS "depth";`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(DOWN_SQL))
}

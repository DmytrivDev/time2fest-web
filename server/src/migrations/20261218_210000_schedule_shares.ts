import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// "Share my schedule" by a short link (owner decision 2026-12-18). No Payload schema change (the snapshot JSON is a
// copy of the previous one); raw SQL on the same connection, the named DDL deviation of SPEC-15 [П-1].
// - `schedule_shares`: one row per link. `id` is the random public id (10 chars, `SCHEDULE_SHARE_ID_ALPHABET`).
//   The row belongs to the subject's profile row: erasing the profile (account deletion, guest merge, guest prune)
//   removes its links (ON DELETE CASCADE); the `profile` subject-data handler also deletes them explicitly.
// - One ACTIVE link per subject (partial unique index); a link turned off keeps its row (`disabled_at`) so its address
//   answers "gone" and is never handed out again.
// Expand-only (check 9): a new table the previous image never reads. Check 8: no backfill needed.

export const UP_SQL = `
  CREATE TABLE IF NOT EXISTS "schedule_shares" (
    "id" text NOT NULL PRIMARY KEY,
    "subject_id" text NOT NULL REFERENCES "profiles" ("subject_id") ON DELETE CASCADE,
    "show_nick" boolean DEFAULT true NOT NULL,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    "disabled_at" timestamptz,
    "opens" integer DEFAULT 0 NOT NULL,
    CONSTRAINT "schedule_shares_id_check" CHECK ("id" ~ '^[23456789abcdefghjkmnpqrstuvwxyz]{10}$')
  );
  CREATE UNIQUE INDEX IF NOT EXISTS "schedule_shares_active_uq" ON "schedule_shares" ("subject_id") WHERE "disabled_at" IS NULL;
  CREATE INDEX IF NOT EXISTS "schedule_shares_subject_idx" ON "schedule_shares" ("subject_id");`

export const DOWN_SQL = `
  DROP INDEX IF EXISTS "schedule_shares_subject_idx";
  DROP INDEX IF EXISTS "schedule_shares_active_uq";
  DROP TABLE IF EXISTS "schedule_shares";`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(DOWN_SQL))
}

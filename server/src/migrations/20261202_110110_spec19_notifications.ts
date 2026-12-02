import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// SPEC-19 PA2 (W4; AC-9, AC-10, AC-13, NFR-4). No Payload schema change (the snapshot JSON is a copy of the previous
// one); raw SQL on the same connection, the named DDL deviation of SPEC-15 [П-1] (migration-safety check 1).
// - `notifications`: one row per (subject, key); the key is `Notif.id` and carries the season [А3]. Rows are never
//   trimmed (the list shows the 60 newest): the primary key is the tombstone that stops a key cut off beyond 60 from
//   coming back (AC-9). Erase deletes all of a subject's rows (AC-13).
// - `notif_settings`: one row per subject; an absent row means the defaults. `kinds` holds only the 5 toggle kinds.
// - `profiles_schedule_gin`: serves the T-15 query `schedule @> ARRAY[eventId]` (NFR-4).
// Expand-only (check 9): new tables and an index the previous image never reads. Check 8: no backfill needed.

export const UP_SQL = `
  CREATE TABLE IF NOT EXISTS "notifications" (
    "subject" text NOT NULL,
    "key" text NOT NULL,
    "kind" text NOT NULL,
    "season" text NOT NULL,
    "params" jsonb NOT NULL,
    "href" text NOT NULL,
    "flag" text,
    "created_at" bigint NOT NULL,
    "read_at" bigint,
    PRIMARY KEY ("subject", "key"),
    CONSTRAINT "notifications_kind_check" CHECK ("kind" IN ('live', 'stamp', 'reply', 'goal', 'streak', 'pay', 'account'))
  );
  CREATE INDEX IF NOT EXISTS "notifications_subject_created_idx" ON "notifications" ("subject", "created_at" DESC);

  CREATE TABLE IF NOT EXISTS "notif_settings" (
    "subject" text NOT NULL PRIMARY KEY,
    "enabled" boolean NOT NULL,
    "kinds" jsonb NOT NULL,
    "updated_at" bigint NOT NULL
  );

  CREATE INDEX IF NOT EXISTS "profiles_schedule_gin" ON "profiles" USING gin ("schedule");`

export const DOWN_SQL = `
  DROP INDEX IF EXISTS "profiles_schedule_gin";
  DROP TABLE IF EXISTS "notif_settings";
  DROP INDEX IF EXISTS "notifications_subject_created_idx";
  DROP TABLE IF EXISTS "notifications";`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(DOWN_SQL))
}

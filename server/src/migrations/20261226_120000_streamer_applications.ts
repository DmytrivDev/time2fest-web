import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// Streamer Pass applications: the owner's decision in Telegram and the letter (owner decision 2026-12-26). No Payload schema
// change (the snapshot JSON is a copy of the previous one); raw SQL on the same connection, the named DDL deviation of SPEC-15 [П-1].
// - `streamer_application_work`: what the server did about an application of `/apply/`. No personal data: the application itself
//   (names, email, link) stays in the private R2 bucket; here are its id, the state, the Telegram message id and the letter's state.
//   One row per application, changed under its lock: one code and one letter whoever decides (bot, dashboard, a repeat).
// - `streamer_invites.origin`: 'application' - other words on the invitation page; 'gift' (default) - every invitation so far.
// Expand-only (check 9): a new table and a column the previous image never names; the default fills it. Check 8: no backfill needed.

export const UP_SQL = `
  ALTER TABLE "streamer_invites" ADD COLUMN IF NOT EXISTS "origin" text NOT NULL DEFAULT 'gift' CHECK ("origin" IN ('gift', 'application'));

  CREATE TABLE IF NOT EXISTS "streamer_application_work" (
    "id" text NOT NULL PRIMARY KEY CHECK ("id" ~ '^[0-9a-f]{32}$'),
    "state" text NOT NULL DEFAULT 'new' CHECK ("state" IN ('new', 'approved', 'rejected')),
    "created_at" bigint NOT NULL,
    "decided_at" bigint,
    "decided_by" text CHECK ("decided_by" IN ('telegram', 'dashboard')),
    "invite_id" uuid,
    "rev" integer NOT NULL DEFAULT 1,
    "stored_rev" integer NOT NULL DEFAULT 1,
    "notify_at" bigint,
    "notify_lost" boolean NOT NULL DEFAULT false,
    "message_id" bigint,
    "shown" text,
    "shown_rev" integer NOT NULL DEFAULT 0,
    "mail_state" text CHECK ("mail_state" IN ('due', 'sending', 'sent', 'failed')),
    "mail_reason" text,
    "mail_attempts" integer NOT NULL DEFAULT 0,
    "mail_since" bigint,
    "mail_next_at" bigint,
    "mail_at" bigint,
    "erased_at" bigint
  );`

export const DOWN_SQL = `
  DROP TABLE IF EXISTS "streamer_application_work";
  ALTER TABLE "streamer_invites" DROP COLUMN IF EXISTS "origin";`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(DOWN_SQL))
}

import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// SPEC-19 PB2 (W40; AC-41, AC-48, AC-63). No Payload schema change (the snapshot JSON is a copy of the previous
// one); raw SQL on the same connection, the named DDL deviation of SPEC-15 [П-1] (migration-safety check 1).
// - `rating_votes`: one row per (subject, season, event); a repeat vote replaces the row (AC-41). Erase deletes the
//   subject's rows (AC-50). The index serves the snapshot totals per event.
// - `rating_state`: one row per season for the snapshot runner (dirty flag, last publication, last leader message).
// - `reminder_mails`: claim-before-send key (subject, season, midnight) so one reminder is sent per moment even if the
//   task repeats or two nodes run it (AC-63).
// Expand-only (check 9): new tables the previous image never reads. Check 8: no backfill needed.

export const UP_SQL = `
  CREATE TABLE IF NOT EXISTS "rating_votes" (
    "subject" text NOT NULL,
    "season" text NOT NULL,
    "event_id" text NOT NULL,
    "stars" smallint NOT NULL,
    "voted_at" bigint NOT NULL,
    PRIMARY KEY ("subject", "season", "event_id"),
    CONSTRAINT "rating_votes_stars_check" CHECK ("stars" BETWEEN 1 AND 5)
  );
  CREATE INDEX IF NOT EXISTS "rating_votes_season_event_idx" ON "rating_votes" ("season", "event_id");

  CREATE TABLE IF NOT EXISTS "rating_state" (
    "season" text NOT NULL PRIMARY KEY,
    "dirty_since" bigint,
    "last_publish_at" bigint,
    "leader_event" text,
    "leader_msg_at" bigint
  );

  CREATE TABLE IF NOT EXISTS "reminder_mails" (
    "subject" text NOT NULL,
    "season" text NOT NULL,
    "midnight_ms" bigint NOT NULL,
    "claimed_at" bigint NOT NULL,
    "sent_at" bigint,
    "outcome" text,
    PRIMARY KEY ("subject", "season", "midnight_ms")
  );`

export const DOWN_SQL = `
  DROP TABLE IF EXISTS "reminder_mails";
  DROP TABLE IF EXISTS "rating_state";
  DROP INDEX IF EXISTS "rating_votes_season_event_idx";
  DROP TABLE IF EXISTS "rating_votes";`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(DOWN_SQL))
}

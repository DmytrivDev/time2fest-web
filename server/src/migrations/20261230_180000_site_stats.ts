import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// «Статистика» of the owner's page (owner decision 2026-12-30): counts only - no address, user agent, identifier or their sums.
// `site_stat_days`: one row per Kyiv day, metric and country (`*` = everywhere); `site_stat_minutes`: the charts of the last
// days; `site_stats_state`: the switch and the snapshot the page reads. The index serves the comments chart and count.
// Expand-only (check 9): new tables and an index the previous image never reads. Raw tables outside Payload's schema.

export const UP_SQL = `
  CREATE TABLE IF NOT EXISTS "site_stat_days" (
    "day" date NOT NULL,
    "metric" text NOT NULL,
    "country" text NOT NULL DEFAULT '*',
    "n" integer NOT NULL DEFAULT 0,
    "people" integer NOT NULL DEFAULT 0,
    PRIMARY KEY ("metric", "day", "country")
  );
  CREATE TABLE IF NOT EXISTS "site_stat_minutes" (
    "metric" text NOT NULL,
    "minute" integer NOT NULL,
    "n" integer NOT NULL DEFAULT 0,
    PRIMARY KEY ("metric", "minute")
  );
  CREATE TABLE IF NOT EXISTS "site_stats_state" (
    "id" smallint PRIMARY KEY DEFAULT 1 CHECK ("id" = 1),
    "enabled" boolean NOT NULL DEFAULT true,
    "since_ms" bigint,
    "last_ms" bigint,
    "computed_ms" bigint,
    "snapshot" jsonb
  );
  INSERT INTO "site_stats_state" ("id") VALUES (1) ON CONFLICT DO NOTHING;
  CREATE INDEX IF NOT EXISTS "chat_messages_regular_created_idx" ON "chat_messages" ("created_at") INCLUDE ("moderation") WHERE "kind" = 'regular';`

export const DOWN_SQL = `
  DROP INDEX IF EXISTS "chat_messages_regular_created_idx";
  DROP TABLE IF EXISTS "site_stats_state";
  DROP TABLE IF EXISTS "site_stat_minutes";
  DROP TABLE IF EXISTS "site_stat_days";`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(DOWN_SQL))
}

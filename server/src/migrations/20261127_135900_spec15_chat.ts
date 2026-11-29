import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// SPEC-15 [П-1]: raw SQL tables on the rights pool (precedent: spec11_rights, spec14_presence). Hand-written DDL —
// composite reaction key and length/enum checks are the invariants; named in plan item W4. Expand-only: three new
// tables, no existing table changed. All times are server-clock ms (bigint). No IP / fingerprint column (NFR-7).
// Indexes are created together with the (empty) tables, so no lock on a populated table (migration-safety check 8).
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(
    sql.raw(`
  CREATE TABLE "chat_messages" (
    "id" text PRIMARY KEY,
    "room" text NOT NULL,
    "kind" text NOT NULL CHECK ("kind" IN ('regular', 'system')),
    "created_at" bigint NOT NULL,
    "subject_id" text,
    "author_id" text,
    "nick" text,
    "flag_code" text,
    "badges" text[] NOT NULL DEFAULT '{}'::text[],
    "lang" text,
    "text" text CHECK (length("text") <= 500),
    "reply_to" jsonb,
    "reply_to_subject" text,
    "system" jsonb,
    "moderation" text NOT NULL CHECK ("moderation" IN ('ok', 'hidden')),
    "deleted_at" bigint,
    "author_deleted" boolean NOT NULL DEFAULT false,
    "published_at" bigint
  );
  CREATE INDEX "chat_messages_room_created_idx" ON "chat_messages" ("room", "created_at" DESC, "id" DESC);
  CREATE INDEX "chat_messages_subject_idx" ON "chat_messages" ("subject_id");

  CREATE TABLE "chat_reactions" (
    "message_id" text NOT NULL,
    "subject_id" text NOT NULL,
    "reaction" text NOT NULL,
    "created_at" bigint NOT NULL,
    PRIMARY KEY ("message_id", "subject_id", "reaction")
  );
  CREATE INDEX "chat_reactions_subject_idx" ON "chat_reactions" ("subject_id");

  CREATE TABLE "chat_room_settings" (
    "room" text PRIMARY KEY,
    "slow_seconds" integer NOT NULL DEFAULT 0,
    "updated_at" bigint NOT NULL
  );`),
  )
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(
    sql.raw(`
  DROP TABLE IF EXISTS "chat_room_settings";
  DROP INDEX IF EXISTS "chat_reactions_subject_idx";
  DROP TABLE IF EXISTS "chat_reactions";
  DROP INDEX IF EXISTS "chat_messages_subject_idx";
  DROP INDEX IF EXISTS "chat_messages_room_created_idx";
  DROP TABLE IF EXISTS "chat_messages";`),
  )
}

import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// The survey after the celebration and the log of one-time letters (owner decision 2027-01-01). `survey_answers`: one row per
// account; `campaign_mails`: one row per letter and account, claimed before sending (`stop` - asked not to be written to).
// Expand-only (check 9): new tables the previous image never reads. Raw tables outside Payload's schema.

export const UP_SQL = `
  CREATE TABLE IF NOT EXISTS "survey_answers" (
    "survey" text NOT NULL,
    "subject" text NOT NULL,
    "audience" text NOT NULL,
    "locale" text NOT NULL,
    "answers" jsonb NOT NULL,
    "created_at" bigint NOT NULL,
    "updated_at" bigint NOT NULL,
    PRIMARY KEY ("survey", "subject")
  );
  CREATE TABLE IF NOT EXISTS "campaign_mails" (
    "campaign" text NOT NULL,
    "subject" text NOT NULL,
    "claimed_at" bigint NOT NULL,
    "outcome" text,
    PRIMARY KEY ("campaign", "subject")
  );`

export const DOWN_SQL = `
  DROP TABLE IF EXISTS "campaign_mails";
  DROP TABLE IF EXISTS "survey_answers";`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(DOWN_SQL))
}

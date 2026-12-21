import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// Meta Conversions API for pass purchases (owner decision 2026-12-21). No Payload schema change (the snapshot JSON is a
// copy of the previous one); raw SQL on the same connection, the named DDL deviation of SPEC-15 [П-1].
// - `order_marketing`: one row per order whose buyer granted the "marketing" cookie category when starting the
//   checkout (a row = consent). Holds Meta's first-party browser/click ids and the browser user agent, nothing else.
// - The row is deleted once the purchase has been reported (or found not reportable), with its order
//   (ON DELETE CASCADE), on the subject's erasure (`payments/subjectData.ts`), and after 7 days in any case.
// Expand-only (check 9): a new table the previous image never reads. Check 8: no backfill needed.

export const UP_SQL = `
  CREATE TABLE IF NOT EXISTS "order_marketing" (
    "order_id" uuid NOT NULL PRIMARY KEY REFERENCES "orders" ("id") ON DELETE CASCADE,
    "fbp" text CHECK ("fbp" IS NULL OR length("fbp") <= 600),
    "fbc" text CHECK ("fbc" IS NULL OR length("fbc") <= 600),
    "user_agent" text CHECK ("user_agent" IS NULL OR length("user_agent") <= 512),
    "created_at" bigint NOT NULL
  );
  CREATE INDEX IF NOT EXISTS "order_marketing_created_idx" ON "order_marketing" ("created_at");`

export const DOWN_SQL = `
  DROP INDEX IF EXISTS "order_marketing_created_idx";
  DROP TABLE IF EXISTS "order_marketing";`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(DOWN_SQL))
}

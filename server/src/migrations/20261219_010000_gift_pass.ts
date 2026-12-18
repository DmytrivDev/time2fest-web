import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// SPEC-26 [Г2]. No Payload schema change (the snapshot JSON is the previous one); raw SQL as in SPEC-17 [П-2] (the named
// DDL deviation of SPEC-15 [П-1]): one new, empty table next to `orders`. Expand-only: the previous image never reads it.
// Named after `route-share`'s 20261218_210000_schedule_shares so both branches merge in order.

export const UP_SQL = `
  CREATE TABLE "gifts" (
    "id" uuid PRIMARY KEY,
    "order_id" uuid NOT NULL UNIQUE,
    "token" text NOT NULL UNIQUE CHECK (length("token") = 43),
    "buyer_account_id" uuid,
    "recipient_name" text CHECK ("recipient_name" IS NULL OR length("recipient_name") BETWEEN 1 AND 40),
    "signature" text CHECK ("signature" IS NULL OR length("signature") BETWEEN 1 AND 40),
    "locale" text NOT NULL DEFAULT 'en' CHECK ("locale" IN ('uk', 'en', 'es', 'fr')),
    "site_origin" text NOT NULL,
    "created_at" bigint NOT NULL,
    "paid_at" bigint,
    "activated_at" bigint,
    "activated_by" uuid,
    "revoked_at" bigint,
    "refunded_at" bigint,
    "erased_at" bigint
  );
  CREATE INDEX "gifts_buyer_idx" ON "gifts" ("buyer_account_id") WHERE "buyer_account_id" IS NOT NULL;
  CREATE INDEX "gifts_activated_by_idx" ON "gifts" ("activated_by") WHERE "activated_by" IS NOT NULL;
`

export const DOWN_SQL = `
  DROP TABLE IF EXISTS "gifts";
`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(DOWN_SQL))
}

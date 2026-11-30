import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// SPEC-17 P6 (W19, W21, W54; AC-23, AC-48, AC-63). No Payload schema change (the snapshot JSON is a copy of the
// previous one); raw SQL on the same connection, the named DDL deviation of SPEC-15 [П-1] (migration-safety check 1).
// Durable per-order marks of the payments mails and the refund escalation, so retries never duplicate a mail or an alarm:
// - `refund_mail_at` — `passRefundAuto` sent (AC-48);
// - `refund_overdue_at` — `payments/refund-overdue` raised, retries stopped (AC-23);
// - `consent_mail_at` — `passPurchaseConsent` sent; `consent_mail_due_since` — first failed send (the 24 h retry
//   window); `consent_mail_failed_at` — gave up, `payments/consent-mail-failed` raised (AC-63).
// Expand-only (check 9): nullable columns the previous image never reads. Check 8: no backfill needed.

export const UP_SQL = `
  ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "refund_mail_at" bigint;
  ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "refund_overdue_at" bigint;
  ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "consent_mail_at" bigint;
  ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "consent_mail_due_since" bigint;
  ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "consent_mail_failed_at" bigint;
  CREATE INDEX IF NOT EXISTS "orders_consent_mail_due_idx" ON "orders" ("consent_mail_due_since")
    WHERE "consent_mail_due_since" IS NOT NULL AND "consent_mail_at" IS NULL AND "consent_mail_failed_at" IS NULL;`

export const DOWN_SQL = `
  DROP INDEX IF EXISTS "orders_consent_mail_due_idx";
  ALTER TABLE "orders" DROP COLUMN IF EXISTS "consent_mail_failed_at";
  ALTER TABLE "orders" DROP COLUMN IF EXISTS "consent_mail_due_since";
  ALTER TABLE "orders" DROP COLUMN IF EXISTS "consent_mail_at";
  ALTER TABLE "orders" DROP COLUMN IF EXISTS "refund_overdue_at";
  ALTER TABLE "orders" DROP COLUMN IF EXISTS "refund_mail_at";`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(DOWN_SQL))
}

import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// SPEC-17 [П-2]. The generator reports no Payload schema change (blank file); everything below is hand-written raw SQL on
// the same connection, the named DDL deviation of SPEC-15 [П-1] (migration-safety check 1): CHECK / partial-index /
// composite-key invariants Payload fields cannot declare (plan item W7).
// Expand-only (check 9): the previous image never reads these three tables. Check 8: all tables are new and empty.

export const UP_SQL = `
  CREATE TABLE "orders" (
    "id" uuid PRIMARY KEY,
    "client_id" text NOT NULL,
    "subject" text NOT NULL,
    "account_id" uuid,
    "device_id" text,
    "email" text,
    "product_key" text NOT NULL CHECK ("product_key" = 'pass'),
    "creem_product_id" text NOT NULL,
    "price_cents" integer NOT NULL,
    "currency" text NOT NULL CHECK ("currency" = 'USD'),
    "price_version" integer NOT NULL,
    "status" text NOT NULL CHECK ("status" IN ('open', 'pending', 'paid', 'declined', 'cancelled', 'expired', 'refunded')),
    "internal" text CHECK ("internal" IN ('refundNeeded', 'refundRequested', 'refundDue', 'erased')),
    "refund_reason" text CHECK ("refund_reason" IN ('mismatch', 'pass-owned', 'account-deleted', 'merchant', 'dispute')),
    "creem_checkout_id" text,
    "creem_transaction_id" text,
    "creem_order_id" text,
    "creem_customer_id" text,
    "provider_email" text,
    "paid_amount_cents" integer,
    "paid_currency" text,
    "paid_product_id" text,
    "consent_age18_at" bigint NOT NULL,
    "consent_supply_at" bigint NOT NULL,
    "consent_text_version" text NOT NULL,
    "locale" text NOT NULL DEFAULT 'en' CHECK ("locale" IN ('uk', 'en', 'es', 'fr')),
    "return_path" text NOT NULL,
    "pending_since" bigint,
    "paid_at" bigint,
    "refunded_at" bigint,
    "refund_due_since" bigint,
    "refund_attempts" integer NOT NULL DEFAULT 0,
    "created_at" bigint NOT NULL,
    "updated_at" bigint NOT NULL,
    "erased_at" bigint,
    CONSTRAINT "orders_subject_client_uniq" UNIQUE ("subject", "client_id")
  );
  CREATE INDEX "orders_creem_checkout_idx" ON "orders" ("creem_checkout_id");
  CREATE INDEX "orders_creem_transaction_idx" ON "orders" ("creem_transaction_id");
  CREATE INDEX "orders_pending_idx" ON "orders" ("status", "pending_since") WHERE "status" IN ('open', 'pending');
  CREATE INDEX "orders_internal_idx" ON "orders" ("internal") WHERE "internal" IS NOT NULL;
  CREATE INDEX "orders_account_idx" ON "orders" ("account_id");
  CREATE INDEX "orders_device_idx" ON "orders" ("device_id");

  CREATE TABLE "payment_events" (
    "id" uuid PRIMARY KEY,
    "provider_event_id" text NOT NULL UNIQUE,
    "event_type" text NOT NULL,
    "business_key" text,
    "order_id" uuid,
    "state" text NOT NULL CHECK ("state" IN ('received', 'processed', 'ignored', 'unmatched', 'duplicate')),
    "projection" jsonb NOT NULL,
    "received_at" bigint NOT NULL,
    "processed_at" bigint,
    "attempts" integer NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX "payment_events_business_key_uniq" ON "payment_events" ("event_type", "business_key")
    WHERE "state" IN ('received', 'processed') AND "business_key" IS NOT NULL;
  CREATE INDEX "payment_events_received_idx" ON "payment_events" ("received_at") WHERE "state" = 'received';

  CREATE TABLE "payment_products" (
    "creem_product_id" text PRIMARY KEY,
    "key" text NOT NULL CHECK ("key" = 'pass'),
    "mode" text NOT NULL CHECK ("mode" IN ('test', 'live')),
    "price_cents" integer NOT NULL,
    "currency" text NOT NULL,
    "active" boolean NOT NULL,
    "verified_at" bigint NOT NULL
  );`

export const DOWN_SQL = `
  DROP TABLE IF EXISTS "payment_products";
  DROP INDEX IF EXISTS "payment_events_received_idx";
  DROP INDEX IF EXISTS "payment_events_business_key_uniq";
  DROP TABLE IF EXISTS "payment_events";
  DROP INDEX IF EXISTS "orders_device_idx";
  DROP INDEX IF EXISTS "orders_account_idx";
  DROP INDEX IF EXISTS "orders_internal_idx";
  DROP INDEX IF EXISTS "orders_pending_idx";
  DROP INDEX IF EXISTS "orders_creem_transaction_idx";
  DROP INDEX IF EXISTS "orders_creem_checkout_idx";
  DROP TABLE IF EXISTS "orders";`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(DOWN_SQL))
}

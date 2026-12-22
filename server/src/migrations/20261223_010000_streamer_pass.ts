import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// SPEC-27 Streamer Pass. No Payload schema change (the snapshot JSON is a copy of the previous one); raw SQL on the same
// connection, the named DDL deviation of SPEC-15 [П-1].
// - `streamers`: one row per account ([С3]); active = not revoked and its season is still open. `grant_ref` is the order
//   (`creem:<orderId>`) or the invitation (`streamer-invite:<id>`) that gave the tier. No email here.
// - `streamer_avatars`: the current picture of an account ([С6]); the random id is the public address and changes on
//   every upload.
// - `streamer_invites`: one-time codes ([С7]); `channel_key` = sha256 of the channel address (repeatable import).
// - `orders.tier`: 'streamer' for a Streamer Pass order; NULL = the plain pass.
// - `payment_products.key` also takes 'pass:streamer' (a wider CHECK).
// Expand-only (check 9): the previous image never names the new tables or column and keeps writing the key 'pass'.
// Check 8: no backfill needed.

export const UP_SQL = `
  CREATE TABLE "streamers" (
    "account_id" uuid NOT NULL PRIMARY KEY,
    "season" text NOT NULL CHECK ("season" ~ '^[0-9]{4}-[0-9]{2}$'),
    "source" text NOT NULL CHECK ("source" IN ('purchase', 'invite')),
    "grant_ref" text NOT NULL UNIQUE,
    "channel_name" text CHECK (length("channel_name") BETWEEN 1 AND 40),
    "channel_url" text CHECK (length("channel_url") <= 200 AND "channel_url" LIKE 'https://%'),
    "channel_platform" text CHECK ("channel_platform" IN ('twitch', 'youtube', 'other')),
    "hidden" boolean NOT NULL DEFAULT false,
    "created_at" bigint NOT NULL,
    "updated_at" bigint NOT NULL,
    "revoked_at" bigint,
    CHECK (("channel_name" IS NULL) = ("channel_url" IS NULL) AND ("channel_name" IS NULL) = ("channel_platform" IS NULL))
  );

  CREATE TABLE "streamer_avatars" (
    "account_id" uuid NOT NULL PRIMARY KEY,
    "id" text NOT NULL UNIQUE,
    "content_type" text NOT NULL CHECK ("content_type" IN ('image/webp', 'image/jpeg', 'image/png')),
    "width" integer NOT NULL,
    "height" integer NOT NULL,
    "bytes" bytea NOT NULL CHECK (octet_length("bytes") <= 81920),
    "created_at" bigint NOT NULL
  );

  CREATE TABLE "streamer_invites" (
    "id" uuid NOT NULL PRIMARY KEY,
    "code" text NOT NULL UNIQUE CHECK (length("code") = 8),
    "season" text NOT NULL CHECK ("season" ~ '^[0-9]{4}-[0-9]{2}$'),
    "channel_key" text NOT NULL,
    "nick" text NOT NULL,
    "channel_name" text,
    "channel_url" text,
    "channel_platform" text,
    "locale" text NOT NULL CHECK ("locale" IN ('uk', 'en', 'es', 'fr')),
    "created_at" bigint NOT NULL,
    "used_at" bigint,
    "used_by" uuid,
    "revoked_at" bigint,
    "erased_at" bigint,
    UNIQUE ("season", "channel_key")
  );
  CREATE INDEX "streamer_invites_used_by_idx" ON "streamer_invites" ("used_by") WHERE "used_by" IS NOT NULL;

  ALTER TABLE "orders" ADD COLUMN "tier" text CHECK ("tier" = 'streamer');

  ALTER TABLE "payment_products" DROP CONSTRAINT IF EXISTS "payment_products_key_check";
  ALTER TABLE "payment_products" ADD CONSTRAINT "payment_products_key_check" CHECK ("key" IN ('pass', 'pass:streamer'));`

export const DOWN_SQL = `
  DELETE FROM "payment_products" WHERE "key" = 'pass:streamer';
  ALTER TABLE "payment_products" DROP CONSTRAINT IF EXISTS "payment_products_key_check";
  ALTER TABLE "payment_products" ADD CONSTRAINT "payment_products_key_check" CHECK ("key" = 'pass');
  ALTER TABLE "orders" DROP COLUMN IF EXISTS "tier";
  DROP TABLE IF EXISTS "streamer_invites";
  DROP TABLE IF EXISTS "streamer_avatars";
  DROP TABLE IF EXISTS "streamers";`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(UP_SQL))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(DOWN_SQL))
}

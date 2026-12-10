import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "cities" ADD COLUMN "page_slug" varchar;
  ALTER TABLE "cities" ADD COLUMN "region_id" varchar;
  ALTER TABLE "countries" ADD COLUMN "url_slug" varchar;
  ALTER TABLE "countries" ADD COLUMN "main_page_slug" varchar;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "cities" DROP COLUMN "page_slug";
  ALTER TABLE "cities" DROP COLUMN "region_id";
  ALTER TABLE "countries" DROP COLUMN "url_slug";
  ALTER TABLE "countries" DROP COLUMN "main_page_slug";`)
}

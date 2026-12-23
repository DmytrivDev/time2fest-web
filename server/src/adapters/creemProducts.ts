/**
 * The real `ProductCatalog` (SPEC-17 AC-42, [П-14]), ring 4: the active rows of `payment_products` for the current
 * Creem mode, written by `import products`. Used by the `rehearsal` and `production` classes; `test` keeps the
 * settable fake. Amounts are integer cents like the rest of the site state.
 */
import { isSaleKey } from '../domain/site/products';
import type { CatalogProduct, ProductCatalog } from '../site/ports';

export type CreemMode = 'test' | 'live';

/** The slice of a pg pool the catalog and the import need. */
export interface PgQueryable {
  query(text: string, params?: readonly unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

export function createCreemProductCatalog(pool: () => Promise<PgQueryable>, mode: CreemMode): ProductCatalog {
  return {
    async list(): Promise<readonly CatalogProduct[]> {
      const db = await pool();
      const r = await db.query(
        `SELECT creem_product_id, key, price_cents, currency FROM payment_products WHERE mode = $1 AND active = true ORDER BY creem_product_id`,
        [mode],
      );
      return r.rows.flatMap((row) =>
        isSaleKey(row.key) ? [{ id: String(row.creem_product_id), key: row.key, price: { amount: Number(row.price_cents), currency: 'USD' as const } }] : [],
      );
    },
  };
}

/**
 * `import products` (SPEC-17 AC-41, [П-14], [А21]), application layer. Reads `products.creem.<mode>.json`
 * (`{"pass": ["prod_…"], "pass:streamer": ["prod_…"]}`), verifies every id with `CreemPort.getProduct` and upserts `payment_products`. One bad
 * entry rejects the whole run: nothing is written (`apply=false` never writes). Rows of this mode that are no longer
 * listed are deactivated, so the catalog follows the file.
 */
import type { PgQueryable, CreemMode } from '../adapters/creemProducts';
import type { ImportResult } from '../catalog/import';
import type { CreemPort } from './ports';

export interface ProductsImportPorts {
  creem: CreemPort;
  pool: () => Promise<PgQueryable>;
  mode: CreemMode;
  now: () => number;
}

export const productsFile = (mode: CreemMode): string => `products.creem.${mode}.json`;

/** The keys sold this season (SPEC-27: the Streamer Pass is its own product). */
const IMPORT_KEYS: readonly string[] = ['pass', 'pass:streamer'];

interface Verified {
  id: string;
  key: string;
  priceCents: number;
}

export async function importProducts(ports: ProductsImportPorts, run: { apply: boolean; readSource(file: string): unknown }): Promise<ImportResult> {
  const file = productsFile(ports.mode);
  let raw: unknown;
  try {
    raw = run.readSource(file);
  } catch {
    return { code: 1, lines: [`products: cannot read ${file}`] };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { code: 1, lines: [`products: ${file} is not an object of key to id list`] };
  const lines: string[] = [];
  let bad = 0;
  const reject = (what: string, why: string): void => {
    bad += 1;
    lines.push(`products: rejected ${what}: ${why}`);
  };
  const ok: Verified[] = [];
  for (const [key, ids] of Object.entries(raw as Record<string, unknown>)) {
    if (!IMPORT_KEYS.includes(key)) {
      reject(`key ${JSON.stringify(key)}`, 'only the keys "pass" and "pass:streamer" are sold (no toasts)');
      continue;
    }
    if (!Array.isArray(ids) || ids.some((i) => typeof i !== 'string')) {
      reject(`key ${JSON.stringify(key)}`, 'value must be a list of product ids');
      continue;
    }
    for (const id of new Set(ids as string[])) {
      if (ok.some((p) => p.id === id && p.key !== key)) {
        reject(id, 'listed under two keys');
        continue;
      }
      const got = await ports.creem.getProduct(id);
      if (!got.ok) {
        reject(id, `Creem lookup failed (${got.kind}${got.status === undefined ? '' : ` ${got.status}`})`);
        continue;
      }
      const p = got.data;
      if (p.status !== 'active') reject(id, 'archived');
      else if (p.currency !== 'USD') reject(id, `currency ${p.currency}, USD only`);
      else if (p.billingType !== 'onetime') reject(id, 'not a one-time product');
      else if (p.taxMode !== 'inclusive') reject(id, 'tax mode is not inclusive');
      else {
        ok.push({ id, key, priceCents: p.price });
        lines.push(`products: ok ${id} ${p.price} USD${key === 'pass' ? '' : ` (${key})`}`);
      }
    }
  }
  if (bad > 0) {
    lines.push(`products: ${bad} rejected, nothing written`);
    return { code: 1, lines };
  }
  if (!run.apply) {
    lines.push(`products: dry run, ${ok.length} product(s) would be written`);
    return { code: 0, lines };
  }
  const db = await ports.pool();
  const at = ports.now();
  for (const p of ok) {
    await db.query(
      `INSERT INTO payment_products (creem_product_id, key, mode, price_cents, currency, active, verified_at)
       VALUES ($1, $5, $2, $3, 'USD', true, $4)
       ON CONFLICT (creem_product_id) DO UPDATE SET key = EXCLUDED.key, mode = EXCLUDED.mode, price_cents = EXCLUDED.price_cents, currency = 'USD', active = true, verified_at = EXCLUDED.verified_at`,
      [p.id, ports.mode, p.priceCents, at, p.key],
    );
  }
  await db.query(`UPDATE payment_products SET active = false WHERE mode = $1 AND creem_product_id <> ALL($2::text[])`, [ports.mode, ok.map((p) => p.id)]);
  lines.push(`products: applied ${ok.length} product(s)`);
  return { code: 0, lines };
}

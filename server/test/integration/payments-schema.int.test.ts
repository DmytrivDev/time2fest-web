/**
 * SPEC-17 W7 — the `spec17_payments` tables on this slot's Postgres (AC-47, AC-16, AC-63): three tables, enum and
 * currency checks, the `(subject, client_id)` and provider-event unique keys, the business-key partial unique index,
 * and `orders.locale`. The `down` statements drop cleanly (run inside a rolled-back transaction).
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOWN_SQL } from '../../src/migrations/20261130_122614_spec17_payments';
// Later migrations go down first: `order_marketing` (2026-12-21) references `orders`.
import { DOWN_SQL as STREAMER_DOWN_SQL } from '../../src/migrations/20261223_010000_streamer_pass';
import { DOWN_SQL as MARKETING_DOWN_SQL } from '../../src/migrations/20261221_120000_order_marketing';

let pool: pg.Pool;
const tag = `schema-${Date.now()}`;
const stamp = String(Date.now() % 1_000_000).padStart(6, '0');
const uuid = (n: number) => `00000000-0000-4000-8000-${stamp}${String(n).padStart(6, '0')}`;

beforeAll(() => {
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 2 });
});
afterAll(async () => {
  await pool.query(`DELETE FROM orders WHERE subject LIKE $1`, [`${tag}%`]);
  await pool.query(`DELETE FROM payment_events WHERE provider_event_id LIKE $1`, [`${tag}%`]);
  await pool.end();
});

const order = (n: number, over: Record<string, unknown> = {}) => {
  const v = { client_id: `c${n}`, status: 'open', currency: 'USD', product_key: 'pass', locale: 'en', ...over };
  return pool.query(
    `INSERT INTO orders (id, client_id, subject, product_key, creem_product_id, price_cents, currency, price_version, status, consent_age18_at, consent_supply_at, consent_text_version, locale, return_path, created_at, updated_at)
     VALUES ($1,$2,$3,$4,'prod_x',700,$5,1,$6,1,1,'2026-11-26',$7,'/pass',1,1)`,
    [uuid(n), v.client_id, `${tag}-s`, v.product_key, v.currency, v.status, v.locale],
  );
};
const event = (n: number, over: { state?: string; key?: string | null; id?: string } = {}) =>
  pool.query(
    `INSERT INTO payment_events (id, provider_event_id, event_type, business_key, state, projection, received_at) VALUES ($1,$2,'checkout.completed',$3,$4,'{}'::jsonb,1)`,
    [uuid(100 + n), over.id ?? `${tag}-e${n}`, over.key === undefined ? `${tag}-k` : over.key, over.state ?? 'received'],
  );

describe('payments tables', () => {
  it('the three tables exist and orders has locale', async () => {
    const t = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('orders','payment_events','payment_products') ORDER BY 1`,
    );
    expect(t.rows.map((r) => r.table_name)).toEqual(['orders', 'payment_events', 'payment_products']);
    const c = await pool.query(`SELECT column_default FROM information_schema.columns WHERE table_name='orders' AND column_name='locale'`);
    expect(String(c.rows[0]?.column_default)).toContain('en');
  });

  it('checks: status, currency, product key and locale are enums (23514)', async () => {
    await expect(order(1, { status: 'weird' })).rejects.toMatchObject({ code: '23514' });
    await expect(order(2, { currency: 'EUR' })).rejects.toMatchObject({ code: '23514' });
    await expect(order(3, { product_key: 'toast:5' })).rejects.toMatchObject({ code: '23514' });
    await expect(order(4, { locale: 'de' })).rejects.toMatchObject({ code: '23514' });
  });

  it("SPEC-27: orders.tier is 'streamer' or NULL; the product key takes pass:streamer and nothing else new", async () => {
    await order(20);
    await pool.query(`UPDATE orders SET tier = 'streamer' WHERE id = $1`, [uuid(20)]);
    await expect(pool.query(`UPDATE orders SET tier = 'gold' WHERE id = $1`, [uuid(20)])).rejects.toMatchObject({ code: '23514' });
    const def = await pool.query(`SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname = 'payment_products_key_check'`);
    expect(String(def.rows[0]?.d)).toContain('pass:streamer');
    expect(String(def.rows[0]?.d)).not.toContain('toast');
  });

  it('(subject, client_id) is unique (23505)', async () => {
    await order(5, { client_id: 'same' });
    await expect(order(6, { client_id: 'same' })).rejects.toMatchObject({ code: '23505' });
  });

  it('provider_event_id is unique; the business key is unique only while received or processed', async () => {
    await event(1, { id: `${tag}-same`, key: null });
    await expect(event(2, { id: `${tag}-same`, key: null })).rejects.toMatchObject({ code: '23505' });
    await expect(event(3)).resolves.toBeDefined();
    await expect(event(4)).rejects.toMatchObject({ code: '23505' });
    await expect(event(5, { state: 'duplicate' })).resolves.toBeDefined();
    await expect(event(6, { key: null })).resolves.toBeDefined();
    await expect(event(7, { key: null })).resolves.toBeDefined();
    await expect(event(8, { state: 'bogus', key: null })).rejects.toMatchObject({ code: '23514' });
  });

  it('down drops the three tables cleanly (rolled back)', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(STREAMER_DOWN_SQL);
      await client.query(MARKETING_DOWN_SQL);
      await client.query(DOWN_SQL);
      const t = await client.query(
        `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('orders','payment_events','payment_products')`,
      );
      expect(t.rows[0].n).toBe(0);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});

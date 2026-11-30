/**
 * SPEC-17 W9 — `import products` and the real catalog (AC-41, AC-42, [П-14]) on the worktree's test database with the
 * fake Creem: dry run writes nothing, two applies give the same rows, EUR / archived / `toast:*` entries are rejected
 * (and nothing is written), the real adapter lists the imported product, the `test` class keeps the settable fake.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FAKE_API_KEY, FAKE_PRODUCT_ID, startFakeCreem } from '../../../fakes/creem/server.mjs';
import { createCreemProductCatalog, type PgQueryable } from '../../src/adapters/creemProducts';
import { poolOf } from '../../src/adapters/pgPool';
import { payloadOf } from '../../src/container';
import { chooseProduct } from '../../src/domain/site/products';
import { siteOf } from '../../src/endpoints/deps';
import type { Deps } from '../../src/endpoints/types';
import { createCreemClient } from '../../src/payments/creem';
import { importProducts } from '../../src/payments/productsImport';
import { importRegistry } from '../../src/registries/imports';
import { testDeps } from './helpers';

describe('import products', { timeout: 300_000 }, () => {
  let deps: Deps;
  let pool: PgQueryable;
  let fake: { url: string; close(): Promise<void> };
  const creem = () => createCreemClient({ baseUrl: fake.url, apiKey: FAKE_API_KEY, fetch });
  const patch = (product: Record<string, unknown>) =>
    fetch(`${fake.url}/_control/creem`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ product: { id: FAKE_PRODUCT_ID, ...product } }) });
  const run = (apply: boolean, file: unknown) =>
    importProducts({ creem: creem(), mode: 'test', now: () => 1_000, pool: async () => pool }, { apply, readSource: () => file });
  const rows = async () => (await pool.query('SELECT creem_product_id, price_cents, currency, active, mode FROM payment_products ORDER BY 1')).rows;

  beforeAll(async () => {
    fake = (await startFakeCreem({ port: 0 })) as typeof fake;
    deps = testDeps({}, { CREEM_API_KEY_TEST: FAKE_API_KEY, CREEM_API_BASE: fake.url });
    pool = await poolOf(payloadOf(deps));
  }, 300_000);
  beforeEach(async () => {
    await fetch(`${fake.url}/_control/reset`, { method: 'POST' });
    await pool.query('DELETE FROM payment_products');
  });
  afterAll(async () => {
    await pool.query('DELETE FROM payment_products');
    await fake.close();
    await (await payloadOf(deps)()).destroy().catch(() => undefined);
  });

  it('a dry run writes nothing; apply writes the row; a second apply keeps the same rows', async () => {
    const dry = await run(false, { pass: [FAKE_PRODUCT_ID] });
    expect(dry.code).toBe(0);
    expect(await rows()).toEqual([]);
    expect((await run(true, { pass: [FAKE_PRODUCT_ID] })).code).toBe(0);
    const first = await rows();
    expect(first).toEqual([{ creem_product_id: FAKE_PRODUCT_ID, price_cents: 700, currency: 'USD', active: true, mode: 'test' }]);
    expect((await run(true, { pass: [FAKE_PRODUCT_ID] })).code).toBe(0);
    expect(await rows()).toEqual(first);
  });

  it('rejects a EUR product, an archived one and a toast key; nothing is written', async () => {
    await patch({ currency: 'EUR' });
    const eur = await run(true, { pass: [FAKE_PRODUCT_ID] });
    expect(eur.code).toBe(1);
    expect(eur.lines.join('\n')).toMatch(/EUR/);
    await patch({ currency: 'USD', status: 'archived' });
    expect((await run(true, { pass: [FAKE_PRODUCT_ID] })).lines.join('\n')).toMatch(/archived/);
    await patch({ status: 'active' });
    const toast = await run(true, { pass: [FAKE_PRODUCT_ID], 'toast:5': [FAKE_PRODUCT_ID] });
    expect(toast.code).toBe(1);
    expect(toast.lines.join('\n')).toMatch(/toast:5/);
    expect(await rows()).toEqual([]);
  });

  it('an unknown product id is rejected', async () => {
    const r = await run(true, { pass: ['prod_missing'] });
    expect(r.code).toBe(1);
    expect(await rows()).toEqual([]);
  });

  it('an id removed from the file is deactivated', async () => {
    await run(true, { pass: [FAKE_PRODUCT_ID] });
    await run(true, { pass: [] });
    expect((await rows())[0]?.active).toBe(false);
  });

  it('the registry row `products` reads the mode file and writes through the env client', async () => {
    const row = importRegistry.find((r) => r.key === 'products');
    if (!row) throw new Error('registry: no products row');
    expect((await row.run({ apply: true, deps, readSource: () => ({ pass: [FAKE_PRODUCT_ID] }) })).code).toBe(0);
    expect((await rows()).length).toBe(1);
  });

  it('the real adapter lists active rows of its mode; chooseProduct accepts the imported product', async () => {
    await run(true, { pass: [FAKE_PRODUCT_ID] });
    const list = await createCreemProductCatalog(async () => pool, 'test').list();
    expect(list).toEqual([{ id: FAKE_PRODUCT_ID, key: 'pass', price: { amount: 700, currency: 'USD' } }]);
    expect(await createCreemProductCatalog(async () => pool, 'live').list()).toEqual([]);
    expect(chooseProduct(list, 'pass', FAKE_PRODUCT_ID, {}).ok).toBe(true);
  });

  it('the test class keeps the settable fake products port', () => {
    expect(siteOf(deps).testProducts).toBeDefined();
  });
});

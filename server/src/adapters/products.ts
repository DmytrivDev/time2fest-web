/**
 * Adapters of the products port (SPEC-08 AC-18), ring 4. `emptyProducts` is the default of the classes with no
 * provider; `createFakeProducts` is a settable in-memory list used only by the test door in the `test` class. The real
 * adapter (`creemProducts.ts`, SPEC-17 AC-42) serves `rehearsal` and `production`.
 */
import type { CatalogProduct, ProductCatalog } from '../site/ports';

export const emptyProducts: ProductCatalog = Object.freeze({
  list: async (): Promise<readonly CatalogProduct[]> => [],
});

export interface FakeProducts extends ProductCatalog {
  /** Replaces the whole list (a copy is kept). */
  set(list: readonly CatalogProduct[]): void;
}

export function createFakeProducts(initial: readonly CatalogProduct[] = []): FakeProducts {
  const copy = (list: readonly CatalogProduct[]) => list.map((p) => ({ id: p.id, key: p.key, price: { amount: p.price.amount, currency: p.price.currency } }));
  let current = copy(initial);
  return {
    async list() {
      return copy(current);
    },
    set(list) {
      current = copy(list);
    },
  };
}

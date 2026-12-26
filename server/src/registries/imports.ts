/**
 * Import registry (AC-80): sorted, unique rows, one per import domain. `pnpm --dir server import <domain>`
 * runs the row with that key. Later waves (hosting, streams, content) append their rows here.
 */
import { createPayloadImportStore } from '../adapters/payloadCatalog';
import { createPayloadLiveImportStore } from '../adapters/payloadLive';
import { createPayloadStreamsStore } from '../adapters/payloadStreams';
import { importCatalog, type CatalogImportPorts, type ImportResult } from '../catalog/import';
import { importChains } from '../live/import';
import { importChannels } from '../live/importChannels';
import { assertRegistry } from '../platform/registry';
import { eventsOf, liveOf, siteOf } from '../endpoints/deps';
import type { Deps } from '../endpoints/types';
import { createPayloadJournal } from '../adapters/payloadJournal';
import { poolOf } from '../adapters/pgPool';
import { importProducts } from '../payments/productsImport';

export interface ImportContext {
  apply: boolean;
  deps: Deps;
  /** The parsed content of a file of the source directory; throws when it cannot be read. */
  readSource(file: string): unknown;
}

export interface ImportRow {
  key: string;
  run(ctx: ImportContext): Promise<ImportResult>;
}

/** The ports of the catalog import over the process deps (also `ops season:new`, SPEC-22a AC-30). */
export async function catalogImportPortsOf(deps: Deps): Promise<CatalogImportPorts> {
  // The root is loaded here: it imports the other registries, so a static import would be a cycle.
  const { payloadOf } = await import('../container');
  // SPEC-24 D6: the removal rows are revertible; the registry is loaded here for the same cycle reason.
  const { isRevertible } = await import('./revertHandlers');
  return {
    store: createPayloadImportStore(payloadOf(deps)),
    publisher: eventsOf(deps).publisher,
    journal: createPayloadJournal(isRevertible),
    clock: deps.clock,
    // SPEC-08 AC-4, AC-9: a changed catalog bumps the site version in the import's transaction.
    siteVersion: siteOf(deps).store,
  };
}

export const importRegistry: readonly ImportRow[] = [
  {
    key: 'catalog',
    async run(ctx) {
      // The root is loaded here: it imports the other registries, so a static import would be a cycle.
      return importCatalog(await catalogImportPortsOf(ctx.deps), { apply: ctx.apply, readSource: ctx.readSource });
    },
  },
  {
    key: 'chains',
    async run(ctx) {
      const { payloadOf } = await import('../container');
      const { code, lines } = await importChains(
        {
          live: liveOf(ctx.deps).store,
          events: liveOf(ctx.deps).events,
          sources: createPayloadLiveImportStore({ payload: payloadOf(ctx.deps), clock: ctx.deps.clock }),
          publisher: eventsOf(ctx.deps).publisher,
          journal: createPayloadJournal(() => false),
          clock: ctx.deps.clock,
          cfg: liveOf(ctx.deps).cfg,
        },
        { apply: ctx.apply, readSource: ctx.readSource },
      );
      return { code, lines };
    },
  },
  {
    key: 'channels',
    async run(ctx) {
      const { payloadOf } = await import('../container');
      const { code, lines } = await importChannels(
        {
          live: liveOf(ctx.deps).store,
          events: liveOf(ctx.deps).events,
          channels: createPayloadStreamsStore({ payload: payloadOf(ctx.deps), clock: ctx.deps.clock }),
          journal: createPayloadJournal(() => false),
          clock: ctx.deps.clock,
        },
        { apply: ctx.apply, readSource: ctx.readSource },
      );
      return { code, lines };
    },
  },
  {
    // SPEC-17 AC-41: verifies the pass products against Creem and fills `payment_products` (`data/products.creem.<mode>.json`).
    key: 'products',
    async run(ctx) {
      const { payloadOf } = await import('../container');
      const { creemFromEnv } = await import('../payments/fromEnv');
      const payload = payloadOf(ctx.deps);
      const mode = ctx.deps.env.vars.CREEM_MODE === 'live' ? 'live' : 'test';
      const creem = creemFromEnv(ctx.deps.env.vars, mode);
      if (!creem) return { code: 1, lines: [`products: no Creem API key for mode ${mode}`] };
      return importProducts(
        { creem, mode, now: () => ctx.deps.clock.now(), pool: () => poolOf(payload) },
        { apply: ctx.apply, readSource: ctx.readSource },
      );
    },
  },
];

assertRegistry('imports', importRegistry, (r) => r.key);

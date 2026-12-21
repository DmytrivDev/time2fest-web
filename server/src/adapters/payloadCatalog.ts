/**
 * Payload adapter of the catalog read and import ports (AC-63, AC-75 … AC-78), ring 4.
 * Reads are one `find` per collection with `pagination: false`, `depth: 0`. The import's writes carry
 * `t2fImport` (catalog hooks skip), `t2fTrusted` (server-side call) and `t2fActor: 'system:import'`
 * (the audit hook journals each write under that actor).
 */
import { sql } from '@payloadcms/db-postgres';
import { commitTransaction, createLocalReq, initTransaction, killTransaction } from 'payload';
import type { CollectionSlug, Payload, PayloadRequest } from 'payload';
import type {
  CatalogCollectionName,
  CatalogImportStore,
  CatalogReader,
  CatalogStore,
  SeasonStore,
  StoredCatalog,
} from '../catalog/ports';
import { toSnapshotRow, type CatalogSnapshot } from '../domain/catalog/integrity';
import type { Tx } from '../events/ports';

const INTEGRITY_KINDS = ['zones', 'countries', 'cities', 'events'] as const;

const READ_CONTEXT = { t2fTrusted: true, t2fInternal: true };
const IMPORT_CONTEXT = { t2fImport: true, t2fTrusted: true, t2fActor: 'system:import' };
const INTERNAL_CONTEXT = { t2fImport: true, t2fInternal: true, t2fTrusted: true };

const COLLECTIONS = ['zones', 'countries', 'cities', 'events', 'traditions'] as const;

function withContext(req: PayloadRequest, context: Record<string, unknown>): PayloadRequest {
  return { ...req, context: { ...req.context, ...context } } as PayloadRequest;
}

async function findAll(payload: Payload, collection: CollectionSlug, req: PayloadRequest | undefined) {
  const found = await payload.find({
    collection,
    ...(req ? { req: withContext(req, READ_CONTEXT) } : { context: READ_CONTEXT }),
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  return found.docs as unknown as Record<string, unknown>[];
}

/**
 * `findAll` of every collection, in order. On a transaction's request the reads run one after another: they
 * share ONE database connection, and concurrent queries on one transaction client are not safe. Without a
 * transaction each read takes its own pooled connection, so they run side by side.
 */
async function findEach(payload: Payload, collections: readonly CollectionSlug[], req: PayloadRequest | undefined) {
  if (!req?.transactionID) return Promise.all(collections.map((c) => findAll(payload, c, req)));
  const out: Record<string, unknown>[][] = [];
  for (const c of collections) out.push(await findAll(payload, c, req));
  return out;
}

/**
 * THE current season: the latest holiday — the greatest key (`2027-28` after `2026-27`, SPEC-22a [А7]: the season
 * switch goes by the holiday date, no flag); among equal keys the lowest id (numeric order). One lookup for the
 * import, the endpoint and the hooks. The catalog rows (zones, events) are those of this season.
 */
function currentSeasonOf(seasons: readonly Record<string, unknown>[]): Record<string, unknown> | undefined {
  return [...seasons].sort(
    (a, b) => String(b.key).localeCompare(String(a.key), 'en') || String(a.id).localeCompare(String(b.id), 'en', { numeric: true }),
  )[0];
}

/** `CatalogReader` over Payload (the integrity hook of the catalog collections). */
export function createPayloadCatalogReader(): CatalogReader {
  return {
    async snapshot(tx) {
      const req = tx as PayloadRequest;
      const [zones, countries, cities, events] = await findEach(req.payload, INTEGRITY_KINDS, req);
      return {
        zones: (zones ?? []).map((r) => toSnapshotRow('zones', r)),
        countries: (countries ?? []).map((r) => toSnapshotRow('countries', r)),
        cities: (cities ?? []).map((r) => toSnapshotRow('cities', r)),
        events: (events ?? []).map((r) => toSnapshotRow('events', r)),
      } satisfies CatalogSnapshot;
    },
  };
}

/** `SeasonStore` over Payload (the version bump of the catalog hooks). */
export function createPayloadSeasonStore(): SeasonStore {
  return {
    async current(tx) {
      const req = tx as PayloadRequest;
      const doc = currentSeasonOf(await findAll(req.payload, 'seasons', req)) as
        | { id: string | number; tzdbVersion: string; generatedAt?: string | null }
        | undefined;
      return doc ? { id: String(doc.id), tzdbVersion: doc.tzdbVersion, generatedAt: doc.generatedAt ?? null } : null;
    },
    async setGeneratedAt(tx, id, generatedAt) {
      const req = withContext(tx as PayloadRequest, READ_CONTEXT);
      await req.payload.update({ collection: 'seasons', id, data: { generatedAt }, req, depth: 0, overrideAccess: true });
    },
  };
}

export function createPayloadCatalogStore(getPayload: () => Promise<Payload>): CatalogStore {
  return {
    async read(tx) {
      const payload = await getPayload();
      const req = tx as PayloadRequest | undefined;
      const [seasons, ...rest] = await findEach(payload, ['seasons', ...COLLECTIONS], req);
      const first = currentSeasonOf(seasons ?? []);
      const stored: StoredCatalog = {
        season: first
          ? {
              id: String(first.id),
              key: String(first.key),
              generatedAt: String(first.generatedAt),
              tzdbVersion: String(first.tzdbVersion),
            }
          : null,
        zones: rest[0] ?? [],
        countries: rest[1] ?? [],
        cities: rest[2] ?? [],
        events: rest[3] ?? [],
        traditions: rest[4] ?? [],
      };
      return stored;
    },
  };
}

/**
 * The current season's `generatedAt` and `tzdbVersion` only — ONE `find` on `seasons`, the same values
 * `createPayloadCatalogStore().read()` puts in `season`. The site snapshot reads it on every request
 * (SPEC-08 AC-37): reading the whole catalog there starves the connection pool under parallel readers.
 */
export function createPayloadCatalogMeta(getPayload: () => Promise<Payload>): () => Promise<{ generatedAt: string; tzdbVersion: string } | null> {
  return async () => {
    const first = currentSeasonOf(await findAll(await getPayload(), 'seasons', undefined));
    return first ? { generatedAt: String(first.generatedAt), tzdbVersion: String(first.tzdbVersion) } : null;
  };
}

export function createPayloadImportStore(getPayload: () => Promise<Payload>): CatalogImportStore {
  const reads = createPayloadCatalogStore(getPayload);
  return {
    read: reads.read,
    async begin() {
      const payload = await getPayload();
      const req = await createLocalReq({ context: IMPORT_CONTEXT }, payload);
      await initTransaction(req);
      return req;
    },
    async commit(tx: Tx) {
      await commitTransaction(tx as PayloadRequest);
    },
    async rollback(tx: Tx) {
      await killTransaction(tx as PayloadRequest);
    },
    async create(tx, collection: CatalogCollectionName, data) {
      const req = tx as PayloadRequest;
      await req.payload.create({ collection, data: data as never, req, depth: 0, overrideAccess: true });
    },
    async update(tx, collection: CatalogCollectionName, id, data, opts) {
      const req = opts?.silent ? withContext(tx as PayloadRequest, INTERNAL_CONTEXT) : (tx as PayloadRequest);
      await req.payload.update({ collection, id, data: data as never, req, depth: 0, overrideAccess: true });
    },
    async remove(tx, collection: CatalogCollectionName, id) {
      // Internal context: no audit row from the delete hook (the import journals the removal with its undo data).
      const req = withContext(tx as PayloadRequest, INTERNAL_CONTEXT);
      await req.payload.delete({ collection, id, req, depth: 0, overrideAccess: true });
    },
    async lockRow(tx, collection: CatalogCollectionName, id) {
      const req = tx as PayloadRequest;
      const db = req.payload.db as unknown as { sessions: Record<string, { db: { execute(q: unknown): Promise<unknown> } } | undefined> };
      const txId = req.transactionID;
      const session = txId ? db.sessions[String(await txId)]?.db : undefined;
      if (!session) throw new Error('catalog import: lockRow needs an open transaction');
      // The collection slug is the table name (the catalog collections have no custom `dbName`).
      await session.execute(sql`SELECT 1 FROM ${sql.identifier(collection)} WHERE "id" = ${Number(id)} FOR UPDATE`);
      const found = await req.payload.find({ collection, where: { id: { equals: id } }, limit: 1, depth: 0, req, overrideAccess: true });
      return (found.docs[0] as Record<string, unknown> | undefined) ?? null;
    },
    async writeSeason(tx, season) {
      const req = withContext(tx as PayloadRequest, INTERNAL_CONTEXT);
      const data = { key: season.key, generatedAt: season.generatedAt, tzdbVersion: season.tzdbVersion };
      if (season.id) await req.payload.update({ collection: 'seasons', id: season.id, data, req, depth: 0, overrideAccess: true });
      else await req.payload.create({ collection: 'seasons', data, req, depth: 0, overrideAccess: true });
    },
  };
}

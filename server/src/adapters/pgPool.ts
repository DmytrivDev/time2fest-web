/** Payload's pg pool as a plain query port (same unsafe-cast pattern as `readiness.ts`), ring 4. */
import type { Payload } from 'payload';
import type { PgQueryable } from './creemProducts';

export async function poolOf(payload: () => Promise<Payload>): Promise<PgQueryable> {
  const instance = await payload();
  const pool = (instance.db as unknown as { pool?: PgQueryable }).pool;
  if (typeof pool?.query !== 'function') throw new Error('payload database pool is not available');
  return pool;
}

/**
 * Idempotency registry (AC-55, AC-62): one row per idempotent method with its retention
 * class, sorted by `method`; a route names its row by `RouteRow.idempotency`. Empty in
 * SPEC-02; domain waves add their rows.
 */
import type { IdempotencyRow } from '../platform/idempotency';
import { assertRegistry } from '../platform/registry';

export const idempotencyRegistry: readonly IdempotencyRow[] = [
  // Chat send (SPEC-15 AC-9, [А6]): key (subject, clientId), kept 24 h in the fast store; a transient failure is not
  // kept, so a retry of the same clientId sends fresh (P6).
  { method: 'chat-send', retention: 'chat', retryTransient: true },
];

assertRegistry('idempotency', idempotencyRegistry, (r) => r.method);

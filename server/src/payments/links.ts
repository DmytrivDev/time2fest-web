/**
 * Guest-merge row `orders` (SPEC-17 [П-12], AC-26): when a guest signs in, its orders also belong to the account
 * (`account_id`), so the account sees them on any device and gets their `order` events. The creating subject and the
 * device stay as they were. Idempotent for `(fromSubject, toSubject)`.
 */
import type { RightsQuery } from '../rights/ports';
import { ordersStore } from './store';

export interface OrdersLinkPorts {
  db(): Promise<RightsQuery>;
}

export function createOrdersLink<D>(portsOf: (deps: D) => OrdersLinkPorts): { key: string; link(input: { fromSubject: string; toSubject: string; deps: D }): Promise<void> } {
  return {
    key: 'orders',
    async link({ fromSubject, toSubject, deps }) {
      await ordersStore.attachToAccount(await portsOf(deps).db(), fromSubject, toSubject);
    },
  };
}

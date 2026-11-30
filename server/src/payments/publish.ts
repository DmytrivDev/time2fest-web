/**
 * Realtime `order` event (SPEC-17 [П-13], AC-27; W12): published on the personal `orders` channel of the order's
 * ACCOUNT only (`orders:<prefix>user#<accountId>` — the name the site derives from its personal prefix with
 * `ordersPrefixOf`); guest orders are polled. The envelope is the C3 shape `{type:'order', id, data}` where `data` is
 * the contract `OrderEvent` (`{type:'order', order}`). Never throws; a failed publish is logged without order content.
 */
import { randomUUID } from 'node:crypto';
import type { Order, OrderEvent } from '@time2fest/contracts';
import type { ChannelPublisher } from '../realtime/ports';

export interface OrderPublishPorts {
  publisher: () => ChannelPublisher | undefined;
  log: { warn(fields: Record<string, unknown>): void };
}

export async function publishOrder(ports: OrderPublishPorts, accountId: string | null, order: Order): Promise<void> {
  if (accountId === null) return;
  const data: OrderEvent = { type: 'order', order };
  let result: string;
  try {
    const publisher = ports.publisher();
    result = publisher ? (await publisher.publish('orders', accountId, { type: 'order', id: randomUUID(), data })).status : 'not-configured';
  } catch {
    result = 'unavailable';
  }
  if (result !== 'ok') {
    try {
      ports.log.warn({ event: 'order-publish', result });
    } catch {
      // A logger never throws.
    }
  }
}

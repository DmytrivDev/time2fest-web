/**
 * Personal-channel publisher of notifications (SPEC-19 P-5, AC-8): the realtime class `notif`, key = subject, envelope
 * `{type, id, data}` where `data` is the contract `NotifEvent` (the site derives `notif:<p>user#` from its personal
 * prefix). Never throws; a failed publish is logged without item content.
 */
import { randomUUID } from 'node:crypto';
import type { ChannelPublisher } from '../realtime/ports';
import type { NotifPublisher } from './ports';

export interface NotifPublishPorts {
  publisher: () => ChannelPublisher | undefined;
  log: { warn(fields: Record<string, unknown>): void };
}

export function createNotifPublisher(ports: NotifPublishPorts): NotifPublisher {
  return {
    async publish(subject, event) {
      let result: string;
      try {
        const publisher = ports.publisher();
        result = publisher ? (await publisher.publish('notif', subject, { type: event.type, id: randomUUID(), data: event })).status : 'not-configured';
      } catch {
        result = 'unavailable';
      }
      if (result !== 'ok') {
        try {
          ports.log.warn({ event: 'notif-publish', result });
        } catch {
          // A logger never throws.
        }
      }
    },
  };
}

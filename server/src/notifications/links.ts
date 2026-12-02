/**
 * Guest-merge row `notifications` (SPEC-19 AC-12, A14): the guest's inbox and settings move to the account (union by
 * key, read in either; settings are the account's unless they are the defaults). Idempotent for `(from, to)`: the
 * guest's rows are gone after the first run. After a merge that moved rows the account's open sessions get a
 * `snapshot`.
 */
import { NOTIF_LIST_MAX } from '@time2fest/contracts';
import type { NotificationsStore, NotifClock, NotifPublisher } from './ports';

export interface NotificationsLinkPorts {
  store: NotificationsStore;
  publisher: NotifPublisher;
  clock: NotifClock;
}

export function createNotificationsLink<D>(portsOf: (deps: D) => NotificationsLinkPorts): {
  key: string;
  link(input: { fromSubject: string; toSubject: string; deps: D }): Promise<void>;
} {
  return {
    key: 'notifications',
    async link({ fromSubject, toSubject, deps }) {
      const { store, publisher, clock } = portsOf(deps);
      const moved = await store.mergeInto(fromSubject, toSubject, clock.now());
      if (moved === 0) return;
      await publisher.publish(toSubject, { type: 'snapshot', items: await store.list(toSubject, NOTIF_LIST_MAX) });
      const settings = await store.getSettings(toSubject);
      if (settings !== null) await publisher.publish(toSubject, { type: 'settings', settings });
    },
  };
}

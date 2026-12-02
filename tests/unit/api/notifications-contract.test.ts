import { beforeEach } from 'vitest';
import { DEFAULT_NOTIF_SETTINGS } from '@/lib/api/contracts/notifications';
import { createSimNotifications } from '@/lib/api/sim/notifications';
import { useNotifStore } from '@/stores/notifications';
import { describeDomain } from '../../contract/notifications.suite';

type Push = Parameters<ReturnType<typeof useNotifStore.getState>['push']>[0];

beforeEach(() => {
  useNotifStore.setState({ items: [], seen: [], enabled: true, kinds: { ...DEFAULT_NOTIF_SETTINGS.kinds } });
});

describeDomain('notifications (sim)', {
  // Sim is one store: a "subject" is the fresh store state of the test.
  makeSubject: () => ({
    svc: createSimNotifications(),
    create: async (n) => {
      useNotifStore.getState().push({ id: n.key, kind: n.kind, params: n.params, href: n.href ?? '/' } as Push);
    },
  }),
  multiSubject: false,
});

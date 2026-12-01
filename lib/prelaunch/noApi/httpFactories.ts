/**
 * Передстартова збірка: стоїть на місці `@/lib/api/http/prelaunchFactories`. Сповіщень на сервері немає до SPEC-19 —
 * домен `notifications` живе на пристрої (`lib/prelaunch/deviceNotifications`).
 */
import type { ServiceFactories } from '@/lib/api/services';
import { deviceNotifications } from '../deviceNotifications';

export const prelaunchFactories: ServiceFactories = {
  notifications: deviceNotifications,
};

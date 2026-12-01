/**
 * Адаптери, яких немає на сервері, лише для передстартової збірки. Тут порожньо: демо, тестова й робоча збірки беруть
 * лише `HTTP_DOMAINS`. Передстартова підміняє модуль (`resolveAlias` у `next.config.ts` → `lib/prelaunch/noApi/httpFactories.ts`).
 */
import type { ServiceFactories } from '../services';

export const prelaunchFactories: ServiceFactories = {};

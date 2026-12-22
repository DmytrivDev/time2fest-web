/**
 * Адаптери `http` (справжній бекенд) — пишуться разом із бекендом, по домену (`docs/backend/frontend-seam.md`, E1…E5).
 * Ключі — рівно `HTTP_DOMAINS` (`./domains.ts`): тип не дасть пропустити чи додати домен повз список.
 */
import type { ServiceFactories, Services } from '../services';
// Повні шляхи: передстартова збірка підміняє адаптери входу й профілю (`resolveAlias` у `next.config.ts`).
import { createHttpAuth, SESSION_URL } from '@/lib/api/http/auth';
import { createHttpCatalog } from './catalog';
import { createHttpChat } from '@/lib/api/http/chat';
import { createHttpCheckout } from './checkout';
import { createHttpLive } from './live';
import { createHttpNotifications } from './notifications';
import { createHttpPassport } from '@/lib/api/http/passport';
import { createHttpProfile } from '@/lib/api/http/profile';
import { createHttpRating } from './rating';
import { createHttpSite } from './site';
import { createHttpStreamers } from './streamers';
import { createHttpToasts } from './toasts';
import { buildSnapshot } from '../site/buildSnapshot';
import { getData } from '@/lib/data/load';
import { realtimeUrl } from '@/lib/site/hostConfig';
import type { HttpDomain } from './domains';

/**
 * Прапорець збірки `NEXT_PUBLIC_REALTIME`: без нього гілка з `import()` мертва, і `centrifuge` у пакет не потрапляє (як
 * `site.ts`). Адреса — в рантаймі від хоста (`lib/site/hostConfig.ts`); без неї адаптери живуть без realtime.
 */
const loadRealtime = process.env.NEXT_PUBLIC_REALTIME === '1' ? () => import('./realtime').then((m) => m.getRealtimeTransport()) : null;
const realtimeLoader = () => (loadRealtime && realtimeUrl() ? loadRealtime : null);

const factories: { [K in HttpDomain]: () => Services[K] } = {
  auth: () => createHttpAuth({ transport: realtimeLoader() }),
  profile: () => createHttpProfile({ transport: realtimeLoader() }),
  catalog: () => createHttpCatalog(),
  chat: () => createHttpChat({ transport: realtimeLoader(), catalog: getData, sessionUrl: SESSION_URL }),
  checkout: () => createHttpCheckout({ transport: realtimeLoader(), pollOpen: true }),
  notifications: () => createHttpNotifications({ transport: realtimeLoader() }),
  passport: () => createHttpPassport({ transport: realtimeLoader() }),
  rating: () => createHttpRating({ transport: realtimeLoader() }),
  // Запасний знімок збірки (FR-EDGE-06 крок 5) впорскуємо тут, щоб адаптер не тягнув `lib/data`.
  site: () => createHttpSite({ buildSnapshot: () => buildSnapshot(getData().meta) }),
  streamers: () => createHttpStreamers(),
  // Ланцюжки збірки — для передстартової збірки (без мережі); так само впорскуємо, щоб адаптер не тягнув `lib/data`.
  // Тостів цього сезону немає — порожня стрічка (SPEC-22b), щоб робоча збірка не падала в «сервіс недоступний».
  toasts: () => createHttpToasts(),
  live: () => createHttpLive({ buildChains: () => [...getData().chainsByEventId.values()] }),
};

export const httpFactories: ServiceFactories = factories;

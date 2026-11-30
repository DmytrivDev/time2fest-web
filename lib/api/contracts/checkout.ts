/**
 * Контракт домену «Оплата» (SPEC-17, `docs/backend/frontend-seam.md`): ОДИН асинхронний процес покупки Новорічного паса.
 * Типи й охоронці живуть у `@time2fest/contracts` (`checkout.ts`) — тут їх реекспорт і інтерфейс сервісу.
 *
 * start → перехід на сторінку оплати Creem (hosted checkout) → повернення на `returnPath` → статус замовлення:
 * опитуванням `status()` і/або realtime `subscribe()`, яке живить підписаний вебхук Creem (перевірка підпису на сервері).
 * Лише вебхук видає пас; сторінка повернення нічого не видає. Тостів сезону немає (рішення 2026-11-26).
 */
import type { ApiResult, Unsubscribe } from '../result';
import type { CheckoutSession, CheckoutStartRequest, Order } from '@time2fest/contracts';
import type { Ms } from '@/lib/data/types';

export {
  CHECKOUT_CANCEL_REASONS,
  CHECKOUT_START_REASONS,
  LEGAL_TEXT_VERSIONS,
  ORDER_STATUSES,
  isFinalOrder,
} from '@time2fest/contracts';
export type {
  CheckoutCancelReason,
  CheckoutConsent,
  CheckoutSession,
  CheckoutStartReason,
  CheckoutStartRequest,
  Order,
  OrderEvent,
  OrderStatus,
  Product,
} from '@time2fest/contracts';

/**
 * Помилки `start`: `conflict` з `reason: 'pass-owned'` (на цю пошту/акаунт пас уже є — на акаунті чи ще неприєднаний;
 * показати «увійти»),
 * `conflict` з `price-changed`, `validation`, `rate_limited`, `unavailable` (оплати вимкнено), `network`.
 */
export interface CheckoutService {
  /** `POST /api/checkout`. */
  start(req: CheckoutStartRequest): Promise<ApiResult<CheckoutSession>>;
  /** `GET /api/orders/:id` — опитування після повернення з Creem. */
  status(orderId: string): Promise<ApiResult<Order>>;
  /** Realtime: особистий канал `orders:user#<userId>` — зміни ВСІХ своїх замовлень (події з вебхука Creem). */
  subscribe(onUpdate: (order: Order) => void): Unsubscribe;
  /** «Скасувати» до оплати. `POST /api/orders/:id/cancel`. */
  cancel(orderId: string): Promise<ApiResult<Order>>;
  /** Незавершені замовлення цього гостя чи акаунта — довести до кінця після перезавантаження. `GET /api/me/orders?open=1`. */
  open(): Promise<ApiResult<readonly Order[]>>;
  /**
   * Лише `sim` у тестовій і демо-збірці: годинник сайту, тестова кнопка «підтвердити», «повернути гроші», «Скинути стан гостя». У `http` —
   * немає (підтверджує вебхук). Стори вікон звертаються сюди замість імпорту імітації — щоб її не було в робочій збірці.
   */
  dev?: { setClock(now: () => Ms): void; confirm(clientId: string): void; refund(clientId: string): void; reset(): void };
}

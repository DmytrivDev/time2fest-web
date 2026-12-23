/**
 * Адаптер `http` домену «Тости» без сервера (SPEC-22b): тостів цього сезону немає (рішення власника 2026-11-26),
 * маршрутів `/api/toasts*` на сервері теж (прибрано 4.12). Робоча збірка без адаптера домену показує «сервіс
 * недоступний» на всіх сторінках (`ApiGuard`), тому тут — порожня стрічка: список і «мої» порожні, підписка нічого
 * не робить, перевірка тексту відмовляє `unavailable` (купити тост ніде не можна).
 */
import { fail, ok } from '../result';
import type { ToastsService } from '../contracts/toasts';

export function createHttpToasts(): ToastsService {
  return {
    list: async () => ok([]),
    subscribe: () => () => undefined,
    mine: async () => ok([]),
    check: async () => fail('unavailable', { message: 'toasts are off this season' }),
    peek: () => [],
  };
}

'use client';

/**
 * Сесія пристрою на передстартовому сайті — справжній сервіс входу (`@/lib/api/hooks/auth`, `GET /api/auth/get-session`).
 * Читання гостьової сесії не створює (cookie створює сервер у мить наміру купити: `POST /api/checkout`, SPEC-17 AC-55);
 * після оплати пасу сесію перечитуємо, щоб пас з’явився одразу.
 */
import { authSession } from '@/lib/api/hooks/auth';
import { notifInbox } from '@/lib/api/hooks/notifications';

export function refreshDeviceSession(): Promise<void> {
  return authSession.refresh();
}

/** Перечитування сповіщень після оплати: сервер кладе «оплату зараховано» подією шини трохи пізніше за оплату. */
export const PAYMENT_NOTIF_REFRESH_MS: readonly number[] = [0, 2_000, 6_000];

/**
 * Пакет 4.23 (як на Vercel): замовлення оплачено чи повернено — свіжа сесія (пас одразу) і перечитаний список сповіщень,
 * щоб дзвіночок отримав позначку непрочитаного одразу, а не на щохвилинному перечитуванні (realtime у цій збірці немає).
 */
export function refreshAfterPayment(): void {
  void authSession.refresh().finally(() => {
    for (const ms of PAYMENT_NOTIF_REFRESH_MS) setTimeout(() => void notifInbox.refresh(), ms);
  });
}

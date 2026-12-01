'use client';

/**
 * Сесія пристрою на передстартовому сайті — справжній сервіс входу (`@/lib/api/hooks/auth`, `GET /api/auth/get-session`).
 * Читання гостьової сесії не створює (cookie створює сервер у мить наміру купити: `POST /api/checkout`, SPEC-17 AC-55);
 * після оплати пасу сесію перечитуємо, щоб пас з’явився одразу.
 */
import { authSession } from '@/lib/api/hooks/auth';

export function refreshDeviceSession(): Promise<void> {
  return authSession.refresh();
}

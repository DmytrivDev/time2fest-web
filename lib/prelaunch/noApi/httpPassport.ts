/**
 * Передстартова збірка: штампів паспорта ще немає. Модуль стоїть на місці `@/lib/api/http/passport` (`resolveAlias` у
 * `next.config.ts`): адаптер паспорта не йде в пакет. Звернення до домену падає так само, як до неперенесеного домену шва.
 */
import type { PassportService } from '@/lib/api/contracts/passport';

export function createHttpPassport(): PassportService {
  throw new Error('[api] домен «passport» відсутній у передстартовій збірці');
}

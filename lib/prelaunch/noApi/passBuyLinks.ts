/**
 * Передстартова збірка: картка оформлення пасу (`components/pass/PassBuy`) веде на сторінки мовного дерева, входу немає.
 * Модуль стоїть на місці `@/lib/pass/buyLinks` (`resolveAlias` у `next.config.ts`).
 */
import { useLocale } from 'next-intl';
import type { Locale } from '@/i18n/locales';
import { localeHref } from '@/lib/prelaunch/href';
import type { PassBuyLinks } from '@/lib/pass/buyLinks';

export type { PassBuyLinks };

export const PASS_SIGN_IN = false;

/** Повернення — на ту саму сторінку пасу тією ж мовою (`/uk/pass/`), а не на англійську. */
export function passReturnPath(): string {
  return typeof window === 'undefined' ? '/pass/' : window.location.pathname;
}

export function usePassBuyLinks(): PassBuyLinks {
  const locale = useLocale() as Locale;
  return {
    home: localeHref(locale, '/'),
    pass: localeHref(locale, '/pass/'),
    terms: localeHref(locale, '/terms/'),
    refunds: localeHref(locale, '/refunds/'),
    help: null,
    passport: null,
  };
}

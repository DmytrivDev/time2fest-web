/**
 * Передстартова збірка: картка оформлення пасу (`components/pass/PassBuy`) веде на сторінки мовного дерева; вхід — у самій картці (SPEC-19, `AuthWindow` лишається заглушкою).
 * Модуль стоїть на місці `@/lib/pass/buyLinks` (`resolveAlias` у `next.config.ts`).
 */
import { useLocale } from 'next-intl';
import type { Locale } from '@/i18n/locales';
import { localeHref, splitLocalePath } from '@/lib/prelaunch/href';
import type { PassBuyLinks } from '@/lib/pass/buyLinks';

export type { PassBuyLinks };

export const PASS_SIGN_IN = true;

/**
 * Повернення (Google, Creem) — на сторінку пасу тією ж мовою (`/uk/pass/`), а не на англійську; і тоді, коли картку
 * відкрито в блоці паса на головній: стан оплати («Чекаємо підтвердження», «Пас активний») показує сторінка пасу.
 */
export function passReturnPath(): string {
  if (typeof window === 'undefined') return '/pass/';
  return localeHref(splitLocalePath(window.location.pathname).locale, '/pass/');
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

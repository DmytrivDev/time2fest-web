/**
 * Передстартова збірка: адреси входу, кабінету й графіка мовою сторінки. Модуль стоїть на місці `@/lib/auth/paths`
 * (`resolveAlias` у `next.config.ts`); повний сайт бере шляхи як є. Мова — `useLocale` у компонентах, поза React — з
 * адреси сторінки (`splitLocalePath`). Паспорта й «Оплати й повернення» в цій збірці немає (`hasSitePage`).
 */
import { useLocale } from 'next-intl';
import { useCallback } from 'react';
import type { Locale } from '@/i18n/locales';
import { SITE_PATHS, type SitePathKey } from '@/lib/auth/sitePaths';
import { localeHref, splitLocalePath } from './href';
import { isRouteEnabled } from './pages.mjs';

export type { SitePathKey };

/** Мова поточної сторінки (поза React). */
function pageLocale(): Locale {
  return splitLocalePath(typeof window === 'undefined' ? '/' : window.location.pathname).locale;
}

export function sitePath(key: SitePathKey): string {
  return localeHref(pageLocale(), SITE_PATHS[key]);
}

export function useSitePath(): (key: SitePathKey) => string {
  const locale = useLocale() as Locale;
  return useCallback((key: SitePathKey) => localeHref(locale, SITE_PATHS[key]), [locale]);
}

export function hasSitePage(key: SitePathKey): boolean {
  return isRouteEnabled(SITE_PATHS[key]);
}

export function isAuthPath(path: string): boolean {
  return /^(\/[a-z]{2})?\/(login|signup)(\/|$|\?)/.test(path);
}

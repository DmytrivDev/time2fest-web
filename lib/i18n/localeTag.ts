/**
 * Теги мов для `Intl` (SPEC-25): мова сайту → BCP 47 з регіоном — для дат, чисел і порівняння назв.
 * `uk-UA` форматує так само, як `uk` (виходи українською не змінюються).
 */
import type { Locale } from '@/i18n/locales';
import { IS_DEMO_BUILD } from '@/lib/env';
import { SITE_LOCALE } from './siteLocale';

export const LOCALE_TAGS: Record<Locale, string> = {
  uk: 'uk-UA',
  en: 'en-US',
  es: 'es-ES',
  fr: 'fr-FR',
};

/** Тег `Intl` для мови сайту; невідома мова повертається як є. */
export function localeTag(locale: string): string {
  return (LOCALE_TAGS as Record<string, string>)[locale] ?? locale;
}

/**
 * Тег для службових форматувань у коді сторінок (великі літери штампа, час панелі машини часу). Мова збірки; демо, де ці
 * місця досі працювали з `uk`, лишається на `uk-UA` — виходи демо не змінюються.
 */
export const SITE_INTL_TAG: string = IS_DEMO_BUILD ? LOCALE_TAGS.uk : localeTag(SITE_LOCALE);

/** Великі літери за правилами мови збірки (штамп, ініціал); у демо — як і раніше `uk`. */
export function upperInSite(text: string): string {
  return text.toLocaleUpperCase(SITE_INTL_TAG);
}

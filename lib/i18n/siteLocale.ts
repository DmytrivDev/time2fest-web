/**
 * Мова сайту свята поза мовним деревом (`app/[locale]`). SPEC-25: повний сайт збирається окремо для кожної мови
 * (`scripts/site/build.mjs`, `NEXT_PUBLIC_SITE_LOCALE`, `basePath` `/<мова>` для uk/es/fr); без змінної — українська, як і раніше.
 * Демо (`NEXT_PUBLIC_DEMO=1`, рішення власника 2026-12-07, перевірка Creem) — завжди англійська: тексти зі словника `en.json`
 * (чого бракує — з `uk.json`), назви країн і міст і розповіді — англійські (`lib/data/demoLocale.ts`), час — 24 год.
 * Передстартовий сайт свою мову ставить сам і цього не читає.
 */
import { IS_DEMO_BUILD } from '@/lib/env';
import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';
import { isLocale, type Locale } from '@/i18n/locales';

/** Мова збірки з її змінної; без значення або з невідомим — українська. Демо — англійська. */
export function resolveSiteLocale(raw: string | undefined, demo: boolean, prelaunch: boolean = false): Locale {
  if (demo) return 'en';
  if (prelaunch) return 'uk';
  return isLocale(raw) ? raw : 'uk';
}

export const SITE_LOCALE: Locale = resolveSiteLocale(process.env.NEXT_PUBLIC_SITE_LOCALE, IS_DEMO_BUILD, IS_PRELAUNCH_BUILD);

/** Рядок мовою сайту — для текстів у коді, яким ще немає місця в словнику (службові підписи, константи моделі). */
export function inSiteLocale(text: { uk: string; en: string; es: string; fr: string }): string {
  return text[SITE_LOCALE];
}

/**
 * Мова сайту свята поза мовним деревом (`app/[locale]`). Робоча й тестова збірки — українська, як і раніше.
 * Демо (`NEXT_PUBLIC_DEMO=1`, рішення власника 2026-12-07, перевірка Creem) — англійська: тексти зі словника `en.json`
 * (чого бракує — з `uk.json`), назви країн і міст і розповіді — англійські (`lib/data/demoLocale.ts`), час — 24 год.
 * Передстартовий сайт свою мову ставить сам і цього не читає.
 */
import { IS_DEMO_BUILD } from '@/lib/env';

export const SITE_LOCALE: 'uk' | 'en' = IS_DEMO_BUILD ? 'en' : 'uk';

/** Рядок мовою сайту — для текстів у коді, яким ще немає місця в словнику (службові підписи, константи моделі). */
export function inSiteLocale(text: { uk: string; en: string }): string {
  return text[SITE_LOCALE];
}

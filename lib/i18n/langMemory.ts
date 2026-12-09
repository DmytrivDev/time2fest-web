/**
 * Запам’ятати вибрану мову (SPEC-25 AC-11): той самий ключ `localStorage`, що й у перемикачі передстартового сайту
 * (`components/prelaunch/LangSwitch.tsx`, `LANG_KEY`). Окремий модуль, щоб меню повного сайту не тягнуло стилі
 * передстартового перемикача у свій CSS.
 */
import type { Locale } from '@/i18n/locales';

export const LANG_KEY = 't2f:lang';

export function rememberLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(LANG_KEY, locale);
  } catch {
    // приватний режим — вибір просто не запам’ятається
  }
}

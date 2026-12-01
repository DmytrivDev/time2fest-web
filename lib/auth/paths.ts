/**
 * Адреси сторінок входу, кабінету й графіка — одна точка для спільних компонентів (`components/auth`, `components/account`,
 * `components/schedule`, `lib/auth/returnTo`). Повний сайт: шляхи як є (`/login/`, `/account/`…). Передстартова збірка
 * підміняє модуль (`resolveAlias` у `next.config.ts` → `lib/prelaunch/paths.ts`): ті самі шляхи мовою сторінки, а
 * сторінок, яких там немає (паспорт, «Оплата й повернення»), — немає (`hasSitePage`).
 */
import { SITE_PATHS, type SitePathKey } from './sitePaths';

export type { SitePathKey };

/** Адреса сторінки (поза React: обробники, переходи роутером). */
export function sitePath(key: SitePathKey): string {
  return SITE_PATHS[key];
}

/** Адреса сторінки мовою поточної сторінки (у компонентах). */
export function useSitePath(): (key: SitePathKey) => string {
  return sitePath;
}

/** Чи є сторінка в цій збірці (посилання на відсутню не показуємо). На повному сайті є всі. */
export function hasSitePage(key: SitePathKey): boolean {
  void key;
  return true;
}

/** Сторінка входу чи реєстрації (з префіксом мови чи без). */
export function isAuthPath(path: string): boolean {
  return /^(\/[a-z]{2})?\/(login|signup)(\/|$|\?)/.test(path);
}

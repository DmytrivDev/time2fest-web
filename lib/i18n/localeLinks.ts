/**
 * Та сама сторінка іншими мовами - для меню, підвалу, підказки мови й кабінету на обох статусах сайту. Окремий модуль без
 * стилів: меню не тягне CSS перемикача (`components/prelaunch/LangSwitch`).
 */
import { createContext, useContext } from 'react';
import { usePathname } from 'next/navigation';
import type { Locale } from '@/i18n/locales';
import { IS_DEMO_BUILD } from '@/lib/env';
import { switchTarget } from '@/lib/i18n/switchTarget';
import { SITE_LOCALES } from '@/lib/prelaunch/env';
import { localeHref, splitLocalePath } from '@/lib/prelaunch/href';

/** Сторінка без власної адреси (404): шлях, на який ведуть мови. */
export const LangPathContext = createContext<string | null>(null);

/** Кожна мова - окрема збірка (англійська в корені, решта під `/<мова>`); адреса - повний шлях документа. */
export function useLocaleLinks(): { locale: Locale; href: string }[] {
  const pathname = usePathname() ?? '/';
  const fixed = useContext(LangPathContext);
  if (!IS_DEMO_BUILD) return SITE_LOCALES.map((locale) => ({ locale, href: switchTarget(locale, fixed ?? pathname) }));
  const raw = fixed ?? splitLocalePath(pathname).path;
  const path = raw.endsWith('/') ? raw : `${raw}/`;
  return SITE_LOCALES.map((locale) => ({ locale, href: localeHref(locale, path) }));
}

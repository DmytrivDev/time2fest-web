/**
 * SPEC-25 W39 · shared by the language e2e (`tests/e2e/i18n/*.spec.ts`, project `i18n` of `playwright.http.config.ts`).
 * The assembled int build: English at the root, `uk`/`es`/`fr` under `/<l>/`. Locales under test come from
 * `T2F_I18N_LOCALES` (default all four; the smoke build has `uk,es`), so a spec for a locale that is not built is skipped.
 */
import { PAGE_PATHS } from '../../../scripts/site/check.mjs';

export type L = 'en' | 'uk' | 'es' | 'fr';
export const ALL: L[] = ['en', 'uk', 'es', 'fr'];
export const LOCALES: L[] = (process.env.T2F_I18N_LOCALES ?? 'en,uk,es,fr')
  .split(',')
  .map((l) => l.trim())
  .filter((l): l is L => (ALL as string[]).includes(l));

/** Address prefix of a locale: none for English. */
export const prefix = (l: L) => (l === 'en' ? '' : `/${l}`);
/** `path` ('/countries/') under the locale's prefix. */
export const at = (l: L, path: string) => `${prefix(l)}${path}`;

/** The country page used as the representative one (same urlSlug in 4 languages). */
export const COUNTRY = '/country/japan/';

/** [А2] pages (path without prefix), one country page included; 404 is checked separately. */
export const PAGES: string[] = [...PAGE_PATHS, COUNTRY];

/** `<html lang>` expected per locale. */
export const HTML_LANG: Record<L, string> = { en: 'en', uk: 'uk', es: 'es', fr: 'fr' };

/** Menu language pill (a radio) of a locale by its own name. */
export const PILL: Record<L, string> = { en: 'English', es: 'Español', fr: 'Français', uk: 'Українська' };

/** Opens the header menu without caring about the page language (the trigger is the only header button with a dialog popup). */
export const MENU_BUTTON = 'header button[aria-haspopup="dialog"][aria-expanded]';

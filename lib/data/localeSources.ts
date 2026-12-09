/**
 * Словники даних мови збірки (SPEC-25 AC-30…AC-32). Українська збірка — `null` (дані як є). Демо — завжди англійська
 * (`lib/i18n/siteLocale.ts`). Читання через `require` із буквальними перевірками змінних середовища: збирач відсікає чужі
 * гілки, тож у пакет потрапляє лише набір своєї мови (як у `i18n/request.ts`), а не всі три.
 */
/* eslint-disable @typescript-eslint/no-require-imports */
import type { LocaleSources } from './demoLocale';

function pack(names: unknown, stories: unknown, demo: unknown): LocaleSources {
  return { names, stories, demo } as unknown as LocaleSources;
}

function pick(): LocaleSources | null {
  if (
    (process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1') ||
    process.env.NEXT_PUBLIC_SITE_LOCALE === 'en'
  ) {
    return pack(
      require('../../data/prelaunch/names/en.json'),
      require('../../data/prelaunch/content/en.json'),
      require('../../data/demo/en.json'),
    );
  }
  if (process.env.NEXT_PUBLIC_SITE_LOCALE === 'es') {
    return pack(
      require('../../data/prelaunch/names/es.json'),
      require('../../data/prelaunch/content/es.json'),
      require('../../data/demo/es.json'),
    );
  }
  if (process.env.NEXT_PUBLIC_SITE_LOCALE === 'fr') {
    return pack(
      require('../../data/prelaunch/names/fr.json'),
      require('../../data/prelaunch/content/fr.json'),
      require('../../data/demo/fr.json'),
    );
  }
  return null;
}

/** Словники мови збірки; `null` — українська (нічого не перекладати). */
export const SITE_SOURCES: LocaleSources | null = pick();

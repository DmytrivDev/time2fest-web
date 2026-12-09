/**
 * SPEC-25 (NFR-1): тексти для `app/global-error.tsx`. Він підтягував весь `uk.json`, тож збірки en/es/fr везли
 * український словник у клієнтському чанку. Тепер у повному сайті береться лише мова збірки: невеликий зріз просторів,
 * які справді викликають `ErrorContent` і `StaticShell`, з `en.json` ← файл мови (без `uk.json`: паритет ключів
 * `en`/`es`/`fr` стережуть тести каталогів, тож українська тут нічого б не додала, а в en/es/fr її бути не повинно).
 * Українська, демо й передстартова збірки — як раніше: увесь `uk.json`, `lang="uk"`.
 * Читання через `require` із буквальними перевірками змінної середовища (як `lib/data/localeSources.ts`).
 */
/* eslint-disable @typescript-eslint/no-require-imports */
import type { Locale } from '@/i18n/locales';
import { mergeMessages, type MessageTree } from '@/lib/prelaunch/messageSet.mjs';

/** Простори, які викликають `ErrorContent`, `StaticShell` і їхні діти (шапка, меню, підвал, сповіщення). */
export const GLOBAL_ERROR_NAMESPACES = [
  'states',
  'header',
  'footer',
  'menu',
  'notif',
  'a11y',
  'common',
  'primitives',
  'demoTime',
  'offers',
  'nav',
] as const;

export function pickNamespaces(tree: MessageTree, names: readonly string[] = GLOBAL_ERROR_NAMESPACES): MessageTree {
  const out: MessageTree = {};
  for (const n of names) {
    const v = tree[n];
    if (v !== undefined) out[n] = v;
  }
  return out;
}

/** Зріз просторів для мови не-української: `en` ← файл мови. */
export function globalErrorMessages(locale: Locale, files: { en: MessageTree; es?: MessageTree; fr?: MessageTree }): MessageTree {
  const own = locale === 'es' ? files.es : locale === 'fr' ? files.fr : undefined;
  return pickNamespaces(own ? mergeMessages(files.en, own) : files.en);
}

export type GlobalErrorSet = { locale: Locale; messages: MessageTree };

function load(): GlobalErrorSet {
  const demo = process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1';
  const full = !demo && process.env.NEXT_PUBLIC_PRELAUNCH !== '1';
  const loc = process.env.NEXT_PUBLIC_SITE_LOCALE;
  if (full && loc === 'en') return { locale: 'en', messages: globalErrorMessages('en', { en: require('../../messages/en.json') }) };
  if (full && loc === 'es') {
    return { locale: 'es', messages: globalErrorMessages('es', { en: require('../../messages/en.json'), es: require('../../messages/es.json') }) };
  }
  if (full && loc === 'fr') {
    return { locale: 'fr', messages: globalErrorMessages('fr', { en: require('../../messages/en.json'), fr: require('../../messages/fr.json') }) };
  }
  return { locale: 'uk', messages: require('../../messages/uk.json') };
}

export const GLOBAL_ERROR: GlobalErrorSet = load();

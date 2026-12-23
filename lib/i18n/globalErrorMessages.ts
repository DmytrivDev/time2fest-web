/**
 * SPEC-25 (NFR-1): тексти для `app/global-error.tsx`. Він підтягував весь `uk.json`, тож збірки en/es/fr везли
 * український словник у клієнтському чанку. Тепер у повному сайті береться лише мова збірки: невеликий зріз просторів,
 * які справді викликають `ErrorContent` і `StaticShell`, лише з файлу мови (без `uk.json` і без запасного
 * `en.json`: повноту es/fr у цих просторах стереже тест, а чужий каталог у чанку — це витік, NFR-1).
 * Українська, демо й передстартова збірки — як раніше: увесь `uk.json`, `lang="uk"`.
 * Читання через `require` із буквальними перевірками змінної середовища (як `lib/data/localeSources.ts`).
 */
/* eslint-disable @typescript-eslint/no-require-imports */
import type { Locale } from '@/i18n/locales';
import type { MessageTree } from '@/lib/prelaunch/messageSet.mjs';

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
  // SPEC-22b: шапка, меню й підвал повного сайту — тексти time2fest.com (лише ці дві гілки `prelaunch`), з підвалом —
  // плашка cookies. Крапка — гілка простору.
  'prelaunch.header',
  'prelaunch.footer',
  'cookies',
] as const;

export function pickNamespaces(tree: MessageTree, names: readonly string[] = GLOBAL_ERROR_NAMESPACES): MessageTree {
  const out: MessageTree = {};
  for (const n of names) {
    const parts = n.split('.');
    let v: unknown = tree;
    for (const p of parts) v = v && typeof v === 'object' ? (v as MessageTree)[p] : undefined;
    if (v === undefined) continue;
    let o = out;
    for (const p of parts.slice(0, -1)) o = (o[p] ??= {}) as MessageTree;
    o[parts.at(-1)!] = v as MessageTree[string];
  }
  return out;
}

/**
 * Зріз просторів для мови не-української — лише з файлу своєї мови. Без запасного `en.json`: збирач клав би його
 * цілим у чанк es/fr (NFR-1, check.mjs), а повноту es/fr у цих просторах стереже
 * `tests/unit/i18n/global-error-messages.test.ts` (кожен ключ `en` є в es/fr).
 */
export function globalErrorMessages(locale: Locale, files: { en?: MessageTree; es?: MessageTree; fr?: MessageTree }): MessageTree {
  const own = locale === 'es' ? files.es : locale === 'fr' ? files.fr : files.en;
  return pickNamespaces(own ?? {});
}

export type GlobalErrorSet = { locale: Locale; messages: MessageTree };

// Кожен `require` — за буквальною умовою (`process.env.NEXT_PUBLIC_*` без проміжних змінних) і лише зі змінних, які
// `next.config.ts` вбудовує завжди (`env`): невбудована змінна лишається читанням під час роботи, і збирач тягне всі
// гілки (так `NEXT_PUBLIC_PRELAUNCH` тягнув `uk.json` у en/es/fr). Передстартова збірка мови не має: `next.config.ts`
// ставить їй `NEXT_PUBLIC_SITE_LOCALE=uk`, тож вона завжди йде в останню гілку. «Повний сайт» = не демо.
function load(): GlobalErrorSet {
  if (
    !(process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1') &&
    process.env.NEXT_PUBLIC_SITE_LOCALE === 'en'
  ) {
    return { locale: 'en', messages: globalErrorMessages('en', { en: require('../../messages/en.json') }) };
  } else if (
    !(process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1') &&
    process.env.NEXT_PUBLIC_SITE_LOCALE === 'es'
  ) {
    return { locale: 'es', messages: globalErrorMessages('es', { es: require('../../messages/es.json') }) };
  } else if (
    !(process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1') &&
    process.env.NEXT_PUBLIC_SITE_LOCALE === 'fr'
  ) {
    return { locale: 'fr', messages: globalErrorMessages('fr', { fr: require('../../messages/fr.json') }) };
  } else {
    return { locale: 'uk', messages: require('../../messages/uk.json') };
  }
}

export const GLOBAL_ERROR: GlobalErrorSet = load();

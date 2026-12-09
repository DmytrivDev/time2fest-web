/**
 * SPEC-25: набір текстів повного сайту для мови збірки. Українська — `uk.json` без змін (той самий об'єкт);
 * інша мова — `uk.json` ← `en.json` ← файл мови (чого немає в мові — англійською, чого немає й там — українською; AC-23).
 * Правки передстартового сайту `prelaunch.overrides` прибрано з усіх шарів, щоб українські тексти не потрапляли в
 * набір en/es/fr (NFR-1, [А5]). Порожній рядок не перекриває (як `lib/prelaunch/messageSet.mjs`).
 */
import type { Locale } from '@/i18n/locales';
import { mergeMessages, type MessageTree } from '@/lib/prelaunch/messageSet.mjs';

export type MessageFiles = { uk: MessageTree; en?: MessageTree; es?: MessageTree; fr?: MessageTree };

const isTree = (v: unknown): v is MessageTree => v !== null && typeof v === 'object' && !Array.isArray(v);

function withoutPrelaunchOverrides(m: MessageTree | undefined): MessageTree | undefined {
  if (!m || !isTree(m.prelaunch) || !('overrides' in m.prelaunch)) return m;
  const prelaunch = { ...m.prelaunch };
  delete prelaunch.overrides;
  return { ...m, prelaunch };
}

export function fullSiteMessages(locale: Locale, files: MessageFiles): MessageTree {
  if (locale === 'uk') return files.uk;
  const layers = locale === 'en' ? [files.en] : [files.en, files[locale]];
  return mergeMessages(withoutPrelaunchOverrides(files.uk), ...layers.map(withoutPrelaunchOverrides));
}

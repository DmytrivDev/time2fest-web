/** Shared helpers for the catalog tests of SPEC-25 (W28). Not a test file. */
import { createHash } from 'node:crypto';
import uk from '@/messages/uk.json';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
// @ts-expect-error plain .mjs module without types
import { flatten } from '../../../scripts/i18n/icu.mjs';

export const LOCALES = ['uk', 'en', 'es', 'fr'] as const;
export type Loc = (typeof LOCALES)[number];

export const flat: Record<Loc, Record<string, string>> = {
  uk: flatten(uk),
  en: flatten(en),
  es: flatten(es),
  fr: flatten(fr),
};

/** `prelaunch.overrides.*` is the prelaunch-only layer; the full site does not translate it. */
export const isOverride = (key: string): boolean => key.startsWith('prelaunch.overrides.');

export const sha1 = (s: string): string => createHash('sha1').update(s, 'utf8').digest('hex');

/** Keep failure messages readable: first 60 lines. */
export function list(items: string[], max = 60): string {
  const head = items.slice(0, max).join('\n');
  return items.length > max ? `${head}\n… and ${items.length - max} more (${items.length} total)` : head;
}

/**
 * AC-19: an es/fr value equal to the en one, or an en value equal to the uk one, is either translated or listed
 * in same-value-allowlist.json ({locale: {key: reason}}: brand, «Pass», numbers, formats).
 */
import { describe, expect, it } from 'vitest';
import allowlist from './same-value-allowlist.json';
import { flat, isOverride, list } from './catalog-util';

const allow = allowlist as Record<'en' | 'es' | 'fr', Record<string, string>>;
const against = { en: 'uk', es: 'en', fr: 'en' } as const;

describe('каталоги: збіги значень (AC-19)', () => {
  it.each(['en', 'es', 'fr'] as const)('%s: збіг значень лише в переліку з причиною (en з uk, es і fr з en)', (loc) => {
    const base = flat[against[loc]];
    const same = Object.keys(flat.uk).filter((k) => {
      if (isOverride(k)) return false;
      const v = flat[loc][k];
      return typeof v === 'string' && v.trim() !== '' && v === base[k];
    });
    const unlisted = same.filter((k) => !allow[loc][k]);
    expect(unlisted.length, `${loc}: ${unlisted.length} same-value keys not allowlisted\n${list(unlisted)}`).toBe(0);
  });

  it.each(['en', 'es', 'fr'] as const)('%s: у переліку лише наявні ключі з непорожньою причиною', (loc) => {
    const bad = Object.entries(allow[loc]).filter(([k, reason]) => !(k in flat[loc]) || !String(reason).trim());
    expect(bad.map(([k]) => k)).toEqual([]);
  });
});

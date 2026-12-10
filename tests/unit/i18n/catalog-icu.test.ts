/** AC-18: en/es/fr values carry the same {variables}, <tags> and plural/select arguments as the uk value of the same key. */
import { describe, expect, it } from 'vitest';
import { flat, isOverride, list } from './catalog-util';
// @ts-expect-error plain .mjs module without types
import { icuMismatch } from '../../../scripts/i18n/icu.mjs';

describe('каталоги: ICU-аргументи й теги (AC-18)', () => {
  it.each(['en', 'es', 'fr'] as const)('%s: ті самі змінні, теги й аргументи, що в uk', (loc) => {
    const bad: string[] = [];
    for (const [k, ukValue] of Object.entries(flat.uk)) {
      if (isOverride(k)) continue;
      const v = flat[loc][k];
      if (typeof v !== 'string' || v.trim() === '') continue; // absence is the parity test's finding
      const problems: string[] = icuMismatch(ukValue, v);
      if (problems.length) bad.push(`${k}: ${problems.join('; ')}`);
    }
    expect(bad.length, `${loc}: ${bad.length} ICU mismatches\n${list(bad)}`).toBe(0);
  });
});

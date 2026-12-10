/** AC-17: en/es/fr have every uk key (minus prelaunch.overrides.*) with a non-empty value. Red until T4 merges the translations. */
import { describe, expect, it } from 'vitest';
import { flat, isOverride, list } from './catalog-util';

const ukKeys = Object.keys(flat.uk).filter((k) => !isOverride(k));

describe('каталоги: паритет ключів з uk (AC-17)', () => {
  it.each(['en', 'es', 'fr'] as const)('%s має кожен ключ uk непорожнім', (loc) => {
    const missing = ukKeys.filter((k) => {
      const v = flat[loc][k];
      return typeof v !== 'string' || v.trim() === '';
    });
    expect(missing.length, `${loc}: ${missing.length} missing\n${list(missing)}`).toBe(0);
  });

  it('сироти (ключі без пари в uk) лише звітуються', () => {
    const ukAll = new Set(Object.keys(flat.uk));
    for (const loc of ['en', 'es', 'fr'] as const) {
      const orphans = Object.keys(flat[loc]).filter((k) => !ukAll.has(k));
      // expected: en prelaunch.overrides.pass.page.metaTitle; es/fr prefest.faq.q5…a6 — unchanged, only reported.
      process.stdout.write(`[parity] ${loc} orphans (${orphans.length}): ${orphans.join(', ') || 'none'}\n`);
    }
    expect(true).toBe(true);
  });
});

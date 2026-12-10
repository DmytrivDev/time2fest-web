// SPEC-24 W11a (AC-14, AC-16, В14): правило індексації одиниці й meta сторінки поясу.
import { describe, expect, it } from 'vitest';
import { unitIndexable, countryIndexable } from '@/lib/prelaunch/siteData';
import * as files from '../../../scripts/prelaunch/seo-files.mjs';
import { countryPageModels } from '../../../scripts/prelaunch/zone-pages.mjs';

const LOCALES = ['en', 'uk', 'es', 'fr'] as const;

describe('unitIndexable', () => {
  it('для ключа країни збігається з countryIndexable; вимкнений перемикач закриває все', () => {
    for (const m of countryPageModels()) expect(unitIndexable(m.iso)).toBe(countryIndexable(m.iso));
    expect(unitIndexable('JP', LOCALES, false)).toBe(false);
  });

  it('вигаданий ключ без набору — не індексується', () => {
    expect(unitIndexable('US@utc-0600@nowhere')).toBe(false);
  });

  it('sitemap збігається з правилом: основна сторінка — за країною, інші — за одиницею', () => {
    const open = new Set(files.openRoutes([...LOCALES], true));
    for (const m of countryPageModels().filter((x) => x.multi))
      for (const p of m.pages) expect(open.has(p.path), p.path).toBe(unitIndexable(p.main ? m.iso : p.unitKey));
  });
});

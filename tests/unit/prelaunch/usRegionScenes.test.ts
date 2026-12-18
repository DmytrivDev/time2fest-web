import { describe, expect, it } from 'vitest';
import { getData } from '@/lib/data/load';
import { countryPagesOf } from '@/lib/pages/countryPages';
import { COUNTRY_EXTRAS } from '@/lib/prelaunch/site';
import { sceneFile } from '@/lib/prelaunch/kits';

// Кожна сторінка країни з поясами/регіонами має сцену; перший регіон поясу (Чикаго, Гаваї…) бере одиницю `ISO@пояс`.
describe('every country page has a scene', () => {
  it('no zone or region page without a scene', () => {
    const data = getData();
    const missing: string[] = [];
    for (const c of data.countries) {
      const pages = countryPagesOf(data, c, COUNTRY_EXTRAS[c.iso]?.urlSlug ?? c.slug);
      for (const p of pages) {
        const region = p.main || p.zoneMain ? undefined : (p.regionId ?? undefined);
        if (!sceneFile(c.iso, p.zoneId, p.main, region)) missing.push(p.path);
      }
    }
    expect(missing).toEqual([]);
  });
});

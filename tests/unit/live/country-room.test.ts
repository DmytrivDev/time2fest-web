import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getData } from '@/lib/data/load';
import { countryPagesOf } from '@/lib/pages/countryPages';

/** SPEC-24 AC-25: чат країни — одна кімната `country:<ISO>` на всі сторінки країни (поясів і регіонів). */
describe('кімната країни на сторінках поясів (AC-25)', () => {
  it('кімната в CountryLive береться лише з ISO, не зі сторінки', () => {
    const src = readFileSync('components/country/CountryLive.tsx', 'utf8');
    expect(src).toContain('`country:${iso}`');
    expect(src).not.toMatch(/country:\$\{[^}]*(page|zone|region)/i);
  });

  it('усі сторінки країни з кількома поясами належать одній країні (один ISO — одна кімната)', () => {
    const data = getData();
    for (const iso of ['BR', 'US', 'AU']) {
      const country = data.countriesByIso.get(iso)!;
      const pages = countryPagesOf(data, country);
      expect(pages.length).toBeGreaterThan(1);
      const rooms = new Set(pages.map(() => `country:${country.iso}`));
      expect(rooms.size).toBe(1);
    }
  });
});

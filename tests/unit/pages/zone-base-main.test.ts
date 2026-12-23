import { describe, expect, it } from 'vitest';
import { switchTarget } from '@/lib/i18n/switchTarget';
import { zoneBaseMain } from '@/lib/pages/zoneBaseMain';
import { getData } from '@/lib/data/load';
import { countryPagesOf, hasZonePages, mainPage } from '@/lib/pages/countryPages';
import { urlSlugOf } from '@/lib/i18n/countrySlug';

// AC-18 (SPEC-24, SPEC-22b): перемикач мови не веде на запасну основу країни з поясами — лише на основну сторінку поясу.
describe('zoneBaseMain', () => {
  const multi = getData().countries.find((c) => hasZonePages(countryPagesOf(getData(), c)))!;
  const base = `/country/${urlSlugOf(multi)}/`;
  const main = mainPage(countryPagesOf(getData(), multi))!.path;

  it('основа країни з поясами → основна сторінка поясу', () => {
    expect(main).not.toBe(base);
    expect(zoneBaseMain(base)).toBe(main);
    expect(switchTarget('es', base)).toBe(`/es${main}`);
  });

  it('інші шляхи — без змін', () => {
    expect(zoneBaseMain('/countries/')).toBe('/countries/');
    expect(zoneBaseMain(main)).toBe(main);
    expect(zoneBaseMain('/country/nope-nope/')).toBe('/country/nope-nope/');
  });
});

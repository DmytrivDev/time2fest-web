import { afterEach, describe, expect, it } from 'vitest';
import { countryHref } from '@/lib/prelaunch/countryHref';
import { COUNTRY_EXTRAS } from '@/lib/prelaunch/site';

/** Передстарт: посилання країн у «Моєму графіку» — сторінка мовного дерева, не `/country/<uk-slug>/` (404). */
describe('prelaunch countryHref', () => {
  const at = (path: string) => window.history.replaceState(null, '', path);
  afterEach(() => at('/'));

  it('бере англійський urlSlug за ISO і мову з адреси сторінки, без ?e=', () => {
    const slug = COUNTRY_EXTRAS.KI!.urlSlug;
    at('/uk/schedule/');
    expect(countryHref({ iso: 'KI', slug: 'kirybati' }, { eventId: 'evt_x' })).toBe(`/uk/country/${slug}/tarawa/`);
    at('/fr/schedule/');
    expect(countryHref({ iso: 'KI', slug: 'kirybati' })).toBe(`/fr/country/${slug}/tarawa/`);
    expect(countryHref({ iso: 'JP', slug: 'yaponiia' })).toBe('/fr/country/japan/');
  });

  it('без ISO — slug як є', () => {
    at('/es/schedule/');
    expect(countryHref({ slug: 'xx' })).toBe('/es/country/xx/');
  });
});

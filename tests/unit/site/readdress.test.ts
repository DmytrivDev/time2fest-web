import { describe, expect, it } from 'vitest';
import { readdressManifest, readdressPath, slugMap } from '../../../scripts/boards/readdress.mjs';

const slugs = slugMap(
  { countries: [{ slug: 'velyka-brytaniia', iso: 'GB' }, { slug: 'frantsiia', iso: 'FR' }, { slug: 'nemaie', iso: 'XX' }] },
  { countries: { GB: { urlSlug: 'united-kingdom' }, FR: { urlSlug: 'france' } } },
);

describe('SPEC-25 manifest re-addressing (W7, D7)', () => {
  it('maps catalog slugs to urlSlug; unknown iso keeps the slug (EC-1)', () => {
    expect(slugs).toEqual({ 'velyka-brytaniia': 'united-kingdom', frantsiia: 'france' });
  });

  it.each([
    ['/', '/uk/'],
    ['/countries/', '/uk/countries/'],
    ['/country/velyka-brytaniia/', '/uk/country/united-kingdom/'],
    ['/country/velyka-brytaniia/?e=1&zone=utc%2B0000#chat', '/uk/country/united-kingdom/?e=1&zone=utc%2B0000#chat'],
    ['/country/nemaie/', '/uk/country/nemaie/'],
    ['/uk/rating/', '/uk/rating/'],
    ['https://example.com/', 'https://example.com/'],
  ])('%s -> %s', (from, to) => {
    expect(readdressPath(from, '/uk', slugs)).toBe(to);
  });

  it('rewrites url and goto (string or per-breakpoint object), never seeded data hrefs', () => {
    const manifest = {
      states: [
        { slug: 'a', url: '/country/velyka-brytaniia/' },
        { slug: 'b', url: { d1520: '/', p390: '/room/?s=x' }, steps: [{ goto: '/login/' }, { sleep: 1 }] },
        { slug: 'c', url: '/pass/', seedData: { items: [{ href: '/passport/' }] } },
      ],
    };
    const out = readdressManifest(manifest, '/uk', slugs);
    expect(out.states[0]!.url).toBe('/uk/country/united-kingdom/');
    expect(out.states[1]!.url).toEqual({ d1520: '/uk/', p390: '/uk/room/?s=x' });
    expect(out.states[1]!.steps).toEqual([{ goto: '/uk/login/' }, { sleep: 1 }]);
    expect(out.states[2]!.seedData!.items[0]!.href).toBe('/passport/');
    expect(manifest.states[0]!.url).toBe('/country/velyka-brytaniia/');
  });
});

// Перевірка стану ззовні (scripts/site/state-check.mjs): ознаки стану в розмітці без <script>, батьківські адреси,
// розбіжності. Мережа — заглушка fetch.
import { describe, expect, it } from 'vitest';
import { pageState, parentPaths, parseArgs, sitemapPaths, stateCheck } from '../../../scripts/site/state-check.mjs';

const PRE = '<html lang="en" data-locale-status="draft"><head><title>Pre</title></head><body><main>x</main></body></html>';
const FEST = '<html lang="en"><head><title>Fest</title></head><body><header data-header-dock="full"></header></body></html>';

describe('pageState', () => {
  it('prefest — data-locale-status на <html>; festive — оболонка святкового сайту', () => {
    expect(pageState(PRE)).toBe('prefest');
    expect(pageState(FEST)).toBe('festive');
  });
  it('ознака лише в <script> (дані RSC) не рахується', () => {
    const html = PRE.replace('<main>', '<script>self.__next_f.push(["data-header-dock=\\"full\\""])</script><main>');
    expect(pageState(html)).toBe('prefest');
    expect(pageState('<html><body><script>"data-footer-live"</script></body></html>')).toBe('unknown');
  });
});

describe('адреси', () => {
  it('sitemapPaths і parentPaths: базова сторінка багатопоясної країни теж перевіряється', () => {
    const paths = sitemapPaths(
      '<urlset><url><loc>https://time2fest.com/uk/country/australia/sydney/</loc></url><url><loc>https://time2fest.com/</loc></url></urlset>',
    );
    expect(paths).toEqual(['/uk/country/australia/sydney/', '/']);
    expect(parentPaths(paths)).toEqual(['/uk/', '/uk/country/', '/uk/country/australia/']);
  });
  it('parseArgs: паралельність не більше 4', () => {
    const a = parseArgs(['https://x.test/', 'festive', '--concurrency', '16', '--also', '/about/,/uk/about/']);
    expect(a).toMatchObject({ base: 'https://x.test', state: 'festive', concurrency: 4, also: ['/about/', '/uk/about/'], parents: true });
  });
});

describe('stateCheck', () => {
  it('сторінка не того стану — розбіжність; переадресація батьківської адреси — ні', async () => {
    const pages: Record<string, Response | (() => Response)> = {
      '/sitemap.xml': () => new Response('<urlset><url><loc>https://time2fest.com/country/au/sydney/</loc></url></urlset>'),
      '/country/au/sydney/': () => new Response(FEST),
      '/country/au/': () => new Response(PRE),
      '/country/': () => new Response(null, { status: 301, headers: { location: '/countries/' } }),
    };
    const fetchImpl = (async (input: string | URL | Request) => {
      const p = new URL(String(input)).pathname;
      const hit = pages[p];
      return hit ? (typeof hit === 'function' ? hit() : hit) : new Response('nf', { status: 404 });
    }) as typeof fetch;
    const r = await stateCheck({ base: 'https://m.test', state: 'festive', fetchImpl });
    expect(r).toMatchObject({ checked: 3, festive: 1, prefest: 1, redirects: 1 });
    expect(r.mismatches).toEqual(['/country/au/: prefest, want festive — "Pre"']);
  });
});

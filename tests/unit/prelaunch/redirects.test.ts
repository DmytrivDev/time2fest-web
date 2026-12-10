// SPEC-24 W12 (AC-6, AC-7, AC-19, NFR-1): `_redirects`, sitemap і модель сторінок країн у скриптах збірки.
import { describe, expect, it } from 'vitest';
import { countryPages } from '@time2fest/rules/pages';
import { getData } from '@/lib/data/load';
import { countryPagesOf } from '@/lib/pages/countryPages';
import { COUNTRY_EXTRAS } from '@/lib/prelaunch/site';
import { generateStaticParams } from '@/app/[locale]/country/[slug]/[page]/page.pl';
import * as files from '../../../scripts/prelaunch/seo-files.mjs';
import * as routes from '../../../scripts/prelaunch/routes.mjs';
import { countryPageModels } from '../../../scripts/prelaunch/zone-pages.mjs';

const LOCALES = ['en', 'uk', 'es', 'fr'];
const models = countryPageModels();
const multi = models.filter((m) => m.multi);
const { text, count, dynamic } = files.redirectsFile();
const map = new Map(
  text
    .split('\n')
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => l.split(' ') as [string, string, string])
    .map(([from, to]) => [from, to] as [string, string]),
);

describe('модель сторінок країн у скриптах = правило countryPages', () => {
  it('усі країни: slug, path, cityIds, main, zoneMain, unitKey збігаються з правилом', () => {
    expect(multi).toHaveLength(20);
    const data = getData();
    for (const m of models) {
      const country = data.countriesByIso.get(m.iso)!;
      const rule = countryPagesOf(data, country, COUNTRY_EXTRAS[m.iso]!.urlSlug);
      const pick = (p: { slug: string | null; path: string; cityIds: string[]; main: boolean; zoneMain: boolean; unitKey: string }) => ({
        slug: p.slug, path: p.path, cityIds: p.cityIds, main: p.main, zoneMain: p.zoneMain, unitKey: p.unitKey,
      });
      expect(m.pages.map(pick), m.iso).toEqual(rule.map(pick));
    }
    expect(typeof countryPages).toBe('function');
  });

  it('маршрути передстарту: generateStaticParams сторінки поясу = countryRoutes() скриптів', () => {
    const fromPage = (generateStaticParams() as { slug: string; page: string }[]).map((p) => `/country/${p.slug}/${p.page}/`);
    const fromScripts = routes.countryRoutes().filter((r) => r.split('/').filter(Boolean).length === 3);
    expect([...fromPage].sort()).toEqual([...fromScripts].sort());
  });
});

describe('_redirects: основи країн з кількома поясами', () => {
  it('кожна основа — 301 на основну сторінку для всіх префіксів, з рискою й без', () => {
    for (const m of multi) {
      const main = m.pages.find((p) => p.main)!.path;
      for (const prefix of ['', '/uk', '/es', '/fr', '/en']) {
        const to = prefix === '/en' ? main : `${prefix}${main}`;
        expect(map.get(`${prefix}/country/${m.urlSlug}`), `${prefix} ${m.urlSlug}`).toBe(to);
        expect(map.get(`${prefix}/country/${m.urlSlug}/`), `${prefix} ${m.urlSlug}/`).toBe(to);
      }
    }
  });

  it('старі слаги поясів і островів — одразу на сторінку поясу (без ланцюжка)', () => {
    expect(map.get('/country/bougainville')).toBe('/country/papua-new-guinea/bougainville/');
    expect(map.get('/uk/country/easter-island/')).toBe('/uk/country/chile/easter-island/');
    expect(map.get('/en/country/bougainville')).toBe('/country/papua-new-guinea/bougainville/');
    expect(map.get('/country/gal%C3%A1pagos-islands')).toBe('/country/ecuador/galapagos/');
    // Ціль правила не є джерелом іншого правила.
    for (const [, to] of map) expect(map.has(to), to).toBe(false);
  });

  it('ліміти Cloudflare (NFR-1) і порядок: правила з * — останні', () => {
    expect(count).toBeLessThanOrEqual(2000);
    expect(dynamic).toBeLessThanOrEqual(100);
    const rules = [...map.keys()];
    const first = rules.findIndex((r) => r.includes('*'));
    expect(rules.slice(first).every((r) => r.includes('*'))).toBe(true);
  });
});

describe('sitemap: сторінки поясів (AC-19)', () => {
  it('без основ країн з кількома поясами; кожна адреса — наявна сторінка збірки', () => {
    const open = files.openRoutes(LOCALES, true);
    const pages = new Set(routes.allowedRoutes());
    for (const m of multi) expect(open).not.toContain(`/country/${m.urlSlug}/`);
    for (const r of open) expect(pages.has(r), r).toBe(true);
    expect(files.sitemapXml(LOCALES, true).count).toBe(open.length * LOCALES.length);
  });
});

describe('vercel.json (демо, W14)', () => {
  it('основи країн з кількома поясами — 301 на основну сторінку; файл узгоджений зі скриптом', async () => {
    const fs = await import('node:fs');
    const { demoZoneRedirects, withZoneRedirects } = await import('../../../scripts/site/gen-vercel-redirects.mjs');
    const cur = JSON.parse(fs.readFileSync('vercel.json', 'utf8')) as { redirects: { source: string; destination: string; permanent: boolean }[] };
    const want = demoZoneRedirects();
    expect(want).toHaveLength(multi.length * 2);
    for (const r of want) {
      const got = cur.redirects.find((x) => x.source === r.source);
      expect(got, r.source).toEqual(r);
    }
    expect(JSON.stringify(withZoneRedirects(cur))).toBe(JSON.stringify(cur));
  });
});

// SPEC-22b M2: збірка `prod` повного сайту для домену — службові файли пошуковиків і краю (ті самі генератори, що й
// у передстартової збірки `--index`), відповідність адрес передстарту, перемикач індексації.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as files from '../../../scripts/prelaunch/seo-files.mjs';
import * as routes from '../../../scripts/prelaunch/routes.mjs';
import { countryPageModels } from '../../../scripts/prelaunch/zone-pages.mjs';
import { FLAVORS, writeDomainFiles } from '../../../scripts/site/build.mjs';
import { PAGE_PATHS } from '../../../scripts/site/check.mjs';
import countriesJson from '@/data/countries.json';
import { urlSlugOf } from '@/lib/i18n/countrySlug';

const LOCALES = ['en', 'uk', 'es', 'fr'];
const PUBLIC_HEADERS = fs.readFileSync(path.resolve('public/_headers'), 'utf8');

describe('flavors: лише prod — збірка для домену', () => {
  it('prod має NEXT_PUBLIC_SITE_INDEX=1 і domain; решта — ні (лишаються noindex)', () => {
    expect(FLAVORS.prod).toMatchObject({ env: { NEXT_PUBLIC_SITE_INDEX: '1' }, domain: true, out: 'out' });
    for (const [name, f] of Object.entries(FLAVORS)) {
      if (name === 'prod') continue;
      expect(f.domain, name).toBeFalsy();
      expect(f.env.NEXT_PUBLIC_SITE_INDEX, name).toBeUndefined();
      // Тестові збірки — NEXT_PUBLIC_ENV=test: `SITE_INDEX_BUILD` у lib/prelaunch/seo.ts для них false навіть зі змінною.
      expect(f.env.NEXT_PUBLIC_ENV, name).toBe('test');
    }
  });
});

describe('_redirects повного сайту', () => {
  const pre = files.redirectsFile();
  const full = files.redirectsFile({ fullSite: true });
  const rules = (t: string) => t.split('\n').filter((l) => l && !l.startsWith('#'));

  it('«Ціни» — сторінка і в повному сайті (SPEC-22b, 2026-12-22): правил з /pricing немає; /toasts → /pricing/ тієї ж мови', () => {
    const r = rules(full.text);
    expect(r.filter((l) => /^(\/(uk|es|fr|en))?\/pricing/.test(l))).toEqual([]);
    for (const [p, t] of [['', ''], ['/uk', '/uk'], ['/es', '/es'], ['/fr', '/fr'], ['/en', '']])
      for (const from of [`${p}/toasts`, `${p}/toasts/`]) expect(r, from).toContain(`${from} ${t}/pricing/ 301`);
  });

  it('правила — рівно ті, що на передстарті (старі адреси, основи країн з кількома поясами, /en/*)', () => {
    expect(rules(full.text)).toEqual(rules(pre.text));
    // Динамічні правила — у кінці (ліміт Cloudflare на правила після першого з `*`).
    const all = rules(full.text);
    const firstStar = all.findIndex((l) => l.includes('*'));
    expect(all.slice(firstStar).every((l) => l.includes('*'))).toBe(true);
    expect(full.dynamic).toBe(pre.dynamic);
  });

  it('передстартовий файл не змінився: /toasts → /pricing/, правила з /pricing немає', () => {
    expect(rules(pre.text)).toContain('/toasts /pricing/ 301');
    expect(rules(pre.text).some((l) => l.startsWith('/pricing'))).toBe(false);
  });
});

describe('sitemap і robots повного сайту', () => {
  it('ті самі адреси, що на передстарті, з /pricing/; hreflang 4 мови + x-default', () => {
    const pre = files.openRoutes(LOCALES, true);
    const full = files.openRoutes(LOCALES, true, files.FULL_SITE_STATIC_ROUTES);
    expect(full).toEqual(pre);
    expect(full).toContain('/pricing/');
    const xml = files.sitemapXml(LOCALES, true, files.FULL_SITE_STATIC_ROUTES);
    expect(xml.count).toBe(full.length * LOCALES.length);
    expect(xml.text).toContain('https://time2fest.com/pricing/');
    expect(xml.text).toContain('<xhtml:link rel="alternate" hreflang="x-default" href="https://time2fest.com/"/>');
  });

  it('robots.txt домену — усе відкрито й адреса sitemap', () => {
    expect(files.robotsTxt(true)).toBe('User-agent: *\nAllow: /\n\nSitemap: https://time2fest.com/sitemap.xml\n');
  });
});

describe('_headers повного сайту', () => {
  it('без X-Robots-Tag; кеш /media/*, захисні заголовки; правило /yt/* лишається', () => {
    const h = files.domainHeaders(PUBLIC_HEADERS);
    expect(h).not.toMatch(/X-Robots-Tag/);
    expect(h).toContain('Referrer-Policy: strict-origin-when-cross-origin');
    expect(h).toContain('/yt/*');
    expect(h).toContain('/media/*\n  Cache-Control: public, max-age=86400');
    expect(h).toContain('Strict-Transport-Security: max-age=31536000');
    expect(h).toContain("Content-Security-Policy: frame-ancestors 'self'");
    expect(files.domainHeaders(PUBLIC_HEADERS, { media: false })).not.toContain('/media/*');
    // Сцени з версією в адресі (?v=sha) — кеш назавжди (2026-12-22).
    expect(h).toContain('/scenes/*\n  Cache-Control: public, max-age=31536000, immutable');
  });

  it('public/_headers (демо, тестові збірки) — як було, з noindex', () => {
    expect(PUBLIC_HEADERS).toMatch(/X-Robots-Tag: noindex, nofollow/);
  });
});

describe('writeDomainFiles', () => {
  let tmp = '';
  afterEach(() => {
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    tmp = '';
  });

  it('кладе robots.txt, sitemap.xml, _redirects, _headers для домену, сцени й медіа', () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 't2f-domain-'));
    const root = path.join(tmp, 'root');
    const out = path.join(tmp, 'out');
    fs.mkdirSync(path.join(root, 'content/prelaunch/media'), { recursive: true });
    fs.mkdirSync(path.join(root, 'content/prelaunch/scenes'), { recursive: true });
    fs.writeFileSync(path.join(root, 'content/prelaunch/media/og-1200x630.jpg'), 'jpg');
    fs.writeFileSync(path.join(root, 'content/prelaunch/scenes/index.json'), JSON.stringify({ scenes: { AD: 'AD.svg' } }));
    fs.writeFileSync(path.join(root, 'content/prelaunch/scenes/AD.svg'), '<svg/>');
    fs.mkdirSync(out);
    fs.writeFileSync(path.join(out, '_headers'), PUBLIC_HEADERS);
    const r = writeDomainFiles(out, root);
    expect(r).toMatchObject({ scenes: 1, media: true });
    expect(fs.readFileSync(path.join(out, 'robots.txt'), 'utf8')).toContain('Sitemap: https://time2fest.com/sitemap.xml');
    expect(fs.readFileSync(path.join(out, 'sitemap.xml'), 'utf8')).toContain('/pricing/');
    expect(fs.readFileSync(path.join(out, '_redirects'), 'utf8')).not.toMatch(/^\/pricing/m);
    const h = fs.readFileSync(path.join(out, '_headers'), 'utf8');
    expect(h).not.toMatch(/X-Robots-Tag/);
    expect(h).toContain('/media/*');
    expect(fs.existsSync(path.join(out, 'media/og-1200x630.jpg'))).toBe(true);
    expect(fs.existsSync(path.join(out, 'scenes/AD.svg'))).toBe(true);
    // Генератори читають дані всіх країн (sitemap, _redirects) — на ноутбуці під навантаженням це секунди.
  }, 60_000);
});

describe('адреси передстарту є в повному сайті (SPEC-22b M2, пункт 3)', () => {
  it('кожна сторінка out-prelaunch — сторінка повного сайту або 301 у _redirects повного сайту', () => {
    // Сторінки повного сайту: службові (`PAGE_PATHS` перевірки збірки) + `/country/<urlSlug>/` кожної країни каталогу
    // (`generateStaticParams`, `urlSlugOf`) + сторінки поясів країн з кількома поясами (модель = правило `countryPages`).
    const fullPages = new Set<string>(PAGE_PATHS);
    for (const c of (countriesJson as { countries: { iso: string; slug: string }[] }).countries)
      fullPages.add(`/country/${urlSlugOf(c, false)}/`);
    for (const m of countryPageModels()) for (const p of m.pages) fullPages.add(p.path);
    const redirectSources = new Set(
      files
        .redirectsFile({ fullSite: true })
        .text.split('\n')
        .filter((l) => l && !l.startsWith('#'))
        .map((l) => l.split(' ')[0]),
    );
    const missing = routes.allowedRoutes().filter((r) => !fullPages.has(r) && !redirectSources.has(r));
    expect(missing).toEqual([]);
    // Сторінки, яких у повному сайті немає, — саме ті, що в `FULL_SITE_DROPPED`.
    expect(routes.allowedRoutes().filter((r) => !fullPages.has(r))).toEqual(Object.keys(files.FULL_SITE_DROPPED));
  });
});

describe('SITE_INDEX_BUILD', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  const load = async (env: Record<string, string>) => {
    vi.resetModules();
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    return import('@/lib/prelaunch/seo');
  };

  it('робоча збірка повного сайту з NEXT_PUBLIC_SITE_INDEX=1 — індексується', async () => {
    const m = await load({ NEXT_PUBLIC_SITE_INDEX: '1', NEXT_PUBLIC_ENV: 'production', NEXT_PUBLIC_PRELAUNCH: '' });
    expect(m.SITE_INDEX_BUILD).toBe(true);
    expect(m.INDEX_BUILD).toBe(true);
  });

  it('тестова/демо/репетиційна збірка або передстартова без --index — ні', async () => {
    expect((await load({ NEXT_PUBLIC_SITE_INDEX: '1', NEXT_PUBLIC_ENV: 'test' })).INDEX_BUILD).toBe(false);
    expect((await load({ NEXT_PUBLIC_SITE_INDEX: '1', NEXT_PUBLIC_ENV: 'production', NEXT_PUBLIC_PRELAUNCH: '1', NEXT_PUBLIC_PRELAUNCH_INDEX: '' })).INDEX_BUILD).toBe(false);
    expect((await load({ NEXT_PUBLIC_SITE_INDEX: '', NEXT_PUBLIC_ENV: 'production' })).INDEX_BUILD).toBe(false);
  });
});

// Пакет обох станів сайту (scripts/site/package-states.mjs): розкладка, зіткнення, злиття `_headers` / `_redirects`,
// canonical/hreflang, маніфест. Маленькі набори файлів у тимчасовій теці.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkStatePairs,
  isStatePage,
  mergeHeaders,
  mergeRedirects,
  packageStates,
  planPackage,
  seoDiff,
} from '../../../scripts/site/package-states.mjs';
import { packageSteps } from '../../../scripts/site/build-package.mjs';

const html = (canonical: string, extra = '') =>
  `<!DOCTYPE html><html><head><link rel="canonical" href="https://time2fest.com${canonical}"/>` +
  `<link rel="alternate" hrefLang="en" href="https://time2fest.com${canonical}"/>` +
  `<link rel="alternate" hrefLang="uk" href="https://time2fest.com/uk${canonical}"/>${extra}</head><body>x</body></html>`;

const PRE: Record<string, string> = {
  'index.html': html('/'),
  'index.txt': 'pre rsc /',
  '404.html': 'pre 404',
  'pass/index.html': html('/pass/'),
  'pass/index.txt': 'pre rsc pass',
  'pass/__next._full.txt': 'pre seg',
  'pricing/index.html': html('/pricing/'),
  '_next/static/chunks/shared.js': 'shared',
  'flags/ua.svg': '<svg/>',
  'robots.txt': 'User-agent: *\nAllow: /\n',
  'sitemap.xml': '<urlset/>',
  _headers: '/*\n  Referrer-Policy: strict-origin-when-cross-origin\n\n/media/*\n  Cache-Control: public, max-age=86400\n',
  _redirects: '/toasts /pricing/ 301\n/about/ / 301\n/en/* /:splat 301\n',
};
const FEST: Record<string, string> = {
  'index.html': html('/'),
  'index.txt': 'fest rsc /',
  '404.html': 'fest 404',
  'uk/404.html': 'fest uk 404',
  'pass/index.html': html('/pass/'),
  'pass/index.txt': 'fest rsc pass',
  'pass/__next.pass.__PAGE__.txt': 'fest seg',
  'tv/index.html': html('/tv/'),
  'about/index.html': html('/about/'),
  '_next/static/chunks/shared.js': 'shared',
  '_next/static/chunks/fest.js': 'fest only',
  'robots.txt': 'User-agent: *\nAllow: /\n',
  'sitemap.xml': '<urlset/>',
  '_routes.json': '{}',
  _headers: '/*\n  Referrer-Policy: strict-origin-when-cross-origin\n\n/tv/*\n  X-Extra: 1\n',
  _redirects: '/toasts /pass/ 301\n/pricing/ /pass/ 301\n/pricing /pass/ 301\n/uk/pricing/ /uk/pass/ 301\n/about/ / 301\n/old/ /tv/ 301\n',
};

const dirs: string[] = [];
function write(files: Record<string, string>): string {
  const d = mkdtempSync(join(tmpdir(), 't2f-pkg-'));
  dirs.push(d);
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(d, rel)), { recursive: true });
    writeFileSync(join(d, rel), body);
  }
  return d;
}
function run(pre = PRE, fest = FEST) {
  const prefestDir = write(pre);
  const festiveDir = write(fest);
  const outDir = join(mkdtempSync(join(tmpdir(), 't2f-pkg-out-')), 'out-package');
  dirs.push(dirname(outDir));
  const manifestPath = `${outDir}.manifest.json`;
  const r = packageStates({ prefestDir, festiveDir, outDir, manifestPath });
  const read = (rel: string) => readFileSync(join(outDir, rel), 'utf8');
  return { r, outDir, read, manifestPath };
}

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('isStatePage', () => {
  it('HTML і дані RSC — так; статика, robots і sitemap — ні', () => {
    for (const f of ['index.html', 'a/index.html', '404.html', 'a/index.txt', 'a/__next._full.txt', '__next.!KGxpdmUp.__PAGE__.txt'])
      expect(isStatePage(f), f).toBe(true);
    for (const f of ['_next/static/a.js', 'robots.txt', 'sitemap.xml', 'flags/ua.svg', 'notes.txt']) expect(isStatePage(f), f).toBe(false);
  });
});

describe('packageStates', () => {
  it('розкладка: передстарт у корені без змін, сторінки свята під /__fest, решта свята в корені', () => {
    const { r, read, outDir } = run();
    expect(r.errors).toEqual([]);
    expect(read('pass/index.txt')).toBe('pre rsc pass');
    expect(read('404.html')).toBe('pre 404');
    expect(read('__fest/pass/index.txt')).toBe('fest rsc pass');
    expect(read('__fest/pass/__next.pass.__PAGE__.txt')).toBe('fest seg');
    expect(read('__fest/uk/404.html')).toBe('fest uk 404');
    expect(read('__fest/tv/index.html')).toContain('/tv/');
    expect(read('_next/static/chunks/fest.js')).toBe('fest only');
    expect(read('_next/static/chunks/shared.js')).toBe('shared');
    expect(existsSync(join(outDir, 'tv/index.html'))).toBe(false);
    expect(existsSync(join(outDir, '_routes.json'))).toBe(false);
    expect(existsSync(join(outDir, '__fest/robots.txt'))).toBe(false);
    expect(read('robots.txt')).toBe(PRE['robots.txt']);
  });

  it('_redirects: злиття, /pricing/ лишається сторінкою, без копій під /__fest, динамічні — в кінці', () => {
    const { r, read } = run();
    const text = read('_redirects');
    const lines = text.split('\n').filter((l) => l && !l.startsWith('#'));
    expect(lines).toContain('/toasts /pricing/ 301');
    expect(lines).not.toContain('/toasts /pass/ 301');
    expect(lines.some((l) => l.startsWith('/pricing'))).toBe(false);
    expect(lines.some((l) => l.startsWith('/uk/pricing'))).toBe(false);
    expect(lines).toContain('/old/ /tv/ 301');
    expect(lines).toContain('/about/ / 301');
    expect(lines.some((l) => l.startsWith('/__fest'))).toBe(false);
    expect(lines.at(-1)).toBe('/en/* /:splat 301');
    expect(r.warnings.join('\n')).toContain('/pricing/ /pass/ 301');
  });

  it('_headers: злиття і копія правила сторінки свята з /__fest', () => {
    const { read } = run();
    const text = read('_headers');
    expect(text).toContain('/media/*\n  Cache-Control: public, max-age=86400');
    expect(text).toContain('/tv/*\n  X-Extra: 1');
    expect(text).toContain('/__fest/tv/*\n  X-Extra: 1');
  });

  it('маніфест сторінок обох станів', () => {
    const { manifestPath } = run();
    const m = JSON.parse(readFileSync(manifestPath, 'utf8')) as { prefest: string[]; festive: string[]; both: number };
    expect(m.prefest).toEqual(['/', '/pass/', '/pricing/']);
    expect(m.festive).toEqual(['/', '/about/', '/pass/', '/tv/']);
    expect(m.both).toBe(2);
  });

  it('зіткнення: той самий шлях з іншими байтами — помилка зі списком, пакет не пишеться', () => {
    const { r, outDir } = run(PRE, { ...FEST, '_next/static/chunks/shared.js': 'other', 'flags/ua.svg': '<svg x/>' });
    expect(r.errors.join('\n')).toContain('_next/static/chunks/shared.js');
    expect(r.errors.join('\n')).toContain('flags/ua.svg');
    expect(existsSync(outDir)).toBe(false);
  });

  it('конфлікт _redirects і _headers — помилка', () => {
    const { r } = run(PRE, {
      ...FEST,
      _redirects: '/about/ /pass/ 301\n',
      _headers: '/*\n  Referrer-Policy: no-referrer\n',
    });
    const all = r.errors.join('\n');
    expect(all).toContain('_redirects conflict: /about/');
    expect(all).toContain('_headers conflict: /* Referrer-Policy');
  });

  it('пари станів: сторінка передстарту без святкової — помилка, пакет не пишеться', () => {
    const { r, outDir } = run({ ...PRE, 'help/index.html': html('/help/') }, FEST);
    expect(r.errors.join('\n')).toContain('prefest page without a festive page (1):\n  /help/');
    expect(existsSync(outDir)).toBe(false);
  });

  it('пари станів: правило, що затуляє сторінку /__fest, — помилка', () => {
    const { r } = run({ ...PRE, _redirects: `${PRE._redirects}/__fest/tv/ / 301\n` }, FEST);
    expect(r.errors.join('\n')).toContain('_redirects rule shadows a page (1):\n  /__fest/tv/ / 301');
  });

  it('пари станів: правило святкового стану, що затуляє сторінку передстарту, — помилка', () => {
    const { r } = run(PRE, { ...FEST, _redirects: '/pass/ /tv/ 301\n' });
    expect(r.errors.join('\n')).toContain('/pass/ /tv/ 301 (prefest page /pass/)');
  });

  it('canonical/hreflang сторінки в обох станах мають збігатися', () => {
    const { r } = run(PRE, { ...FEST, 'pass/index.html': html('/pass/', '<link rel="alternate" hrefLang="fr" href="https://time2fest.com/fr/pass/"/>') });
    expect(r.errors.join('\n')).toContain('/pass/: hreflang');
  });

  it('різний sitemap.xml — попередження, у пакеті один (передстартовий)', () => {
    const { r, read } = run(PRE, { ...FEST, 'sitemap.xml': '<urlset><url/></urlset>' });
    expect(r.errors).toEqual([]);
    expect(r.warnings.join('\n')).toContain('sitemap.xml');
    expect(read('sitemap.xml')).toBe('<urlset/>');
  });
});

describe('чисті функції', () => {
  it('planPackage рахує файли без читання диска', () => {
    const p = planPackage(['index.html', 'a.js'], ['index.html', 'a.js', 'b.js', 'robots.txt']);
    expect(p.festMoved).toEqual([{ rel: 'index.html', to: '__fest/index.html' }]);
    expect(p.same).toEqual(['a.js']);
    expect(p.festRoot).toEqual(['b.js']);
    expect(p.singles).toEqual(['robots.txt']);
  });
  it('mergeHeaders: заголовок лише в одному з правил того самого шляху — конфлікт', () => {
    const r = mergeHeaders('/*\n  A: 1\n', '/*\n  A: 1\n  X-Robots-Tag: noindex\n');
    expect(r.conflicts).toHaveLength(1);
  });
  it('mergeRedirects: закодоване джерело /pricing/ теж відкидається', () => {
    expect(mergeRedirects('', '/uk/pricing/ /uk/pass/ 301\n').dropped).toHaveLength(1);
  });
  it('checkStatePairs: базова сторінка багатопоясної країни — переадресація в передстарті, сторінка в святковому стані', () => {
    const preRedirects = [
      { from: '/country/au', to: '/country/au/sydney/', code: '301' },
      { from: '/country/au/', to: '/country/au/sydney/', code: '301' },
    ];
    const base = {
      prePages: ['/', '/country/au/sydney/', '/pricing/', '/uk/pricing/'],
      festPages: ['/', '/country/au/', '/country/au/sydney/'],
      preRedirects,
      festRedirects: [],
    };
    expect(checkStatePairs({ ...base, rules: preRedirects })).toEqual([]);
    // Стара копія під /__fest затуляла святкову сторінку (так було на дзеркалі 2026-12-22).
    const copied = [...preRedirects, { from: '/__fest/country/au/', to: '/country/au/sydney/', code: '301' }];
    expect(checkStatePairs({ ...base, rules: copied }).join('\n')).toContain('/__fest/country/au/ /country/au/sydney/ 301');
  });
  it('checkStatePairs: переадресація передстарту, що в святковому стані веде в нікуди, — помилка; файл і зовнішня ціль — ні', () => {
    const preRedirects = [
      { from: '/old/', to: '/gone/', code: '301' },
      { from: '/api/sitemap.xml', to: '/sitemap.xml', code: '301' },
      { from: '/x/', to: 'https://example.com/', code: '302' },
      { from: '/en/*', to: '/:splat', code: '301' },
    ];
    const e = checkStatePairs({ prePages: ['/'], festPages: ['/'], preRedirects, festRedirects: [], rules: preRedirects });
    expect(e).toHaveLength(1);
    expect(e[0]).toContain('prefest redirect with no target in the festive state (1):\n  /old/ /gone/');
  });
  it('seoDiff: однакові — null', () => {
    expect(seoDiff('/', html('/'), html('/'))).toBeNull();
    expect(seoDiff('/', html('/'), html('/x/'))).toContain('canonical');
  });
});

describe('build:package', () => {
  it('одна команда: обидві збірки, далі пакет', () => {
    const steps = packageSteps([]).map((s) => s.join(' '));
    expect(steps.slice(-3)).toEqual([
      'scripts/prelaunch/build.mjs --index',
      'scripts/site/build.mjs --flavor prod',
      'scripts/site/package-states.mjs --prefest out-prelaunch --festive out --out out-package',
    ]);
  });
  it('один пакет на всі хости: лише prod; пропуск уже зібраних виходів', () => {
    const steps = packageSteps(['--skip-prefest']).map((s) => s.join(' '));
    expect(steps.at(-2)).toBe('scripts/site/build.mjs --flavor prod');
    expect(steps.at(-1)).toContain('--festive out ');
    expect(steps.join('\n')).not.toContain('prelaunch/build.mjs');
    expect(() => packageSteps(['--flavor', 'rehearsal'])).toThrow();
    expect(() => packageSteps(['--flavor', 'test'])).toThrow();
  });
});

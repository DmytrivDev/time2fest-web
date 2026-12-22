import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkOutput, chunkStringsFrom, controlStringsFrom, stripUrls, linkSets, pageMeta, storyText } from '../../../scripts/site/check.mjs';

const LOCALES = ['en', 'uk', 'es', 'fr'] as const;
const PAGES = ['/', '/pass/', '/login/'];
const COUNTRIES = [
  { slug: 'oae', urlSlug: 'united-arab-emirates' },
  { slug: 'japan', urlSlug: 'japan' },
];
const TITLE: Record<string, string> = { en: 'Pass', uk: 'Пас', es: 'Pase', fr: 'Pass' };
const cfgBase = { countries: COUNTRIES, pages: PAGES, privatePaths: ['/login/'] };

const tmp: string[] = [];
afterEach(() => {
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function page(lang: string, o: { title?: string; robots?: string; links?: string; body?: string } = {}) {
  return `<!DOCTYPE html><html lang="${lang}"><head><title>${o.title ?? TITLE[lang]}</title><meta name="description" content="${o.title ?? TITLE[lang]} d"><meta name="robots" content="${o.robots ?? 'noindex, nofollow'}">${o.links ?? ''}</head><body>${o.body ?? ''}</body></html>`;
}
const prefix = (l: string) => (l === 'en' ? '' : `${l}/`);
const href = (l: string, p: string) => `https://time2fest.com${l === 'en' ? '' : `/${l}`}${p}`;
const links = (p: string) =>
  `<link rel="canonical" href="${href('en', p)}">` + [...LOCALES, 'x-default'].map((l) => `<link rel="alternate" hreflang="${l}" href="${href(l === 'x-default' ? 'en' : l, p)}">`).join('');

function put(root: string, rel: string, text: string) {
  const f = path.join(root, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
}

/** A valid mini output: 3 pages + 2 countries + 404, 4 locales. */
function tree(mutate?: (put: (rel: string, text: string) => void, root: string) => void) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-site-'));
  tmp.push(root);
  const w = (rel: string, text: string) => put(root, rel, text);
  w('_headers', '/*\n  X-Robots-Tag: noindex, nofollow\n');
  for (const l of LOCALES) {
    for (const p of PAGES) w(`${prefix(l)}${p.slice(1)}index.html`, page(l, { links: p === '/login/' ? '' : links(p) }));
    for (const u of ['united-arab-emirates', 'japan']) w(`${prefix(l)}country/${u}/index.html`, page(l, { links: links(`/country/${u}/`), title: l === 'fr' && u === 'japan' ? 'Japon' : undefined }));
    w(`${prefix(l)}404.html`, page(l));
  }
  mutate?.(w, root);
  return root;
}
const run = (root: string, extra: Record<string, unknown> = {}) => checkOutput(root, { ...cfgBase, ...extra });
const hit = (errors: string[], re: RegExp) => errors.some((e) => re.test(e));

describe('scripts/site/check.mjs (SPEC-25 W13)', () => {
  it('a valid tree passes', () => {
    expect(run(tree())).toEqual([]);
  });

  it('AC-1/2: a missing page, a missing 404 and an unexpected page are reported; /about/ is allowed', () => {
    const missing = tree((_, r) => fs.rmSync(path.join(r, 'es/pass'), { recursive: true }));
    expect(hit(run(missing), /missing page: \/es\/pass\/index\.html/)).toBe(true);
    const no404 = tree((_, r) => fs.rmSync(path.join(r, 'fr/404.html')));
    expect(hit(run(no404), /missing page: \/fr\/404\.html/)).toBe(true);
    const extra = tree((w) => w('uk/zzz/index.html', page('uk')));
    expect(hit(run(extra), /unexpected page: \/uk\/zzz\//)).toBe(true);
    const about = tree((w) => w('about/index.html', page('en')));
    expect(run(about)).toEqual([]);
  });

  it('AC-3/5: a country missing at its urlSlug and a page at the catalog slug are reported', () => {
    const missing = tree((_, r) => fs.rmSync(path.join(r, 'es/country/united-arab-emirates'), { recursive: true }));
    expect(hit(run(missing), /missing page: \/es\/country\/united-arab-emirates\//)).toBe(true);
    const oae = tree((w) => w('country/oae/index.html', page('en')));
    expect(hit(run(oae), /catalog slug \(AC-5\): \/country\/oae\//)).toBe(true);
  });

  it('AC-6: a page under /en/ is reported', () => {
    const r = tree((w) => w('en/privacy/index.html', page('en')));
    expect(hit(run(r), /page under \/en\/: \/en\/privacy\/index\.html/)).toBe(true);
  });

  it('AC-8: html lang must equal the address language', () => {
    const r = tree((w) => w('es/pass/index.html', page('uk', { title: 'Pase', links: links('/pass/') })));
    expect(hit(run(r), /<html lang> is uk but address language is es: \/es\/pass\//)).toBe(true);
  });

  it('AC-14: a private page with hreflang is reported; without it passes', () => {
    const r = tree((w) => w('fr/login/index.html', page('fr', { links: links('/login/') })));
    expect(hit(run(r), /private page has hreflang \(AC-14\): \/fr\/login\//)).toBe(true);
  });

  it('AC-15: a page without noindex and a _headers without X-Robots-Tag are reported', () => {
    const r = tree((w) => w('pass/index.html', page('en', { robots: 'index, follow', links: links('/pass/') })));
    expect(hit(run(r), /no noindex meta robots \(AC-15\): \/pass\//)).toBe(true);
    const h = tree((w) => w('_headers', '/*\n  Referrer-Policy: x\n'));
    expect(hit(run(h), /_headers lacks/)).toBe(true);
  });

  it('AC-16/24: Cyrillic in title, description or body of en/es/fr is reported; the allowlist is not', () => {
    const t = tree((w) => w('es/pass/index.html', page('es', { title: 'Пас', links: links('/pass/') })));
    expect(hit(run(t), /Cyrillic in <title> \(AC-24\): \/es\/pass\//)).toBe(true);
    const b = tree((w) => w('fr/pass/index.html', page('fr', { links: links('/pass/'), body: '<p>Привіт</p>' })));
    expect(hit(run(b), /Cyrillic in HTML \(AC-24\): \/fr\/pass\//)).toBe(true);
    const ok = tree((w) =>
      w('es/pass/index.html', page('es', { links: links('/pass/'), body: '<a lang="uk">Українська</a> УКР<p data-legal-langs="">Цей документ: <a>Українська</a></p>' })),
    );
    expect(run(ok)).toEqual([]);
    const uk = tree((w) => w('uk/pass/index.html', page('uk', { links: links('/pass/'), body: '<p>Привіт</p>' })));
    expect(run(uk)).toEqual([]);
  });

  it('AC-24: Cyrillic inside URLs (href values, visible http(s):// text) is ignored; plain Cyrillic text still fails', () => {
    const url = 'https://commons.wikimedia.org/wiki/File:Начны_зімовы_Мінск.jpg';
    const ok = tree((w) =>
      w('fr/pass/index.html', page('fr', { links: links('/pass/'), body: `<a href="${url}">${url}</a> <a href="/x/Бишкек.jpg">Credit</a> <p>${url}</p>` })),
    );
    expect(run(ok)).toEqual([]);
    const bad = tree((w) => w('fr/pass/index.html', page('fr', { links: links('/pass/'), body: `<a href="${url}">София</a>` })));
    expect(hit(run(bad), /Cyrillic in HTML \(AC-24\): \/fr\/pass\//)).toBe(true);
    expect(stripUrls('<a href="https://a/Б">x</a> see http://b/София now')).toBe('<a>x</a> see  now');
  });

  it('/404/index.html (also in the baseline) is an allowed extra page', () => {
    expect(run(tree((w) => w('404/index.html', page('en'))))).toEqual([]);
    expect(run(tree((w) => w('uk/404/index.html', page('uk'))))).toEqual([]);
  });

  it('NFR-1: data greetings («¡Feliz Año Nuevo!», «Bonne année !») are not leaks; other strings of that catalog still are', () => {
    const controlStrings = { es: ['¡Feliz Año Nuevo!', 'Frase solo española'], fr: ['Bonne année !'], en: [], uk: [] };
    const data = tree((w) => {
      w('_next/static/chunks/a.js', 'x="¡Feliz Año Nuevo!" y="Bonne année !"');
      w('uk/_next/static/chunks/a.js', 'x="Bonne année !"');
    });
    expect(run(data, { controlStrings })).toEqual([]);
    const leak = tree((w) => w('_next/static/chunks/a.js', 'x="¡Feliz Año Nuevo!" y="Frase solo española"'));
    expect(hit(run(leak, { controlStrings }), /es string «Frase solo española» found in a en file/)).toBe(true);
    const cs = controlStringsFrom({ es: { menu: { a: '¡Feliz Año Nuevo!', b: 'Otra frase española' } }, en: { menu: { a: 'English phrase one' } } });
    expect(cs.es).toEqual(['Otra frase española']);
  });

  it('AC-16: /fr/country/japan/ title must contain «Japon»', () => {
    const bad = tree((w) => w('fr/country/japan/index.html', page('fr', { title: 'Pass', links: links('/country/japan/') })));
    expect(hit(run(bad), /lacks «Japon»/)).toBe(true);
    const good = tree((w) => w('fr/country/japan/index.html', page('fr', { title: 'Nouvel An au Japon', links: links('/country/japan/') })));
    expect(hit(run(good), /Japon/)).toBe(false);
  });

  it('AC-3/13/30 against prelaunch: missing page, differing hreflang, differing story; /pricing/ is a page like any other', () => {
    const story = (t: string) => `<div data-country-story=""><div><h3>H</h3><p class="a">${t}</p><p class="a">Dos</p></div><ul></ul></div>`;
    const pl = fs.mkdtempSync(path.join(os.tmpdir(), 'check-site-pl-'));
    tmp.push(pl);
    for (const l of LOCALES) for (const p of PAGES) put(pl, `${prefix(l)}${p.slice(1)}index.html`, page(l, { links: p === '/login/' ? '' : links(p) }));
    put(pl, 'es/country/japan/index.html', page('es', { links: links('/country/japan/'), body: story('Uno') }));
    const out = tree((w) => w('es/country/japan/index.html', page('es', { links: links('/country/japan/'), body: story('Uno') })));
    expect(run(out, { prelaunchDir: pl, storyCheck: false })).toEqual([]);

    const pricingPl = fs.mkdtempSync(path.join(os.tmpdir(), 'check-site-pl-'));
    tmp.push(pricingPl);
    fs.cpSync(pl, pricingPl, { recursive: true });
    put(pricingPl, 'pricing/index.html', page('en'));
    expect(hit(run(out, { prelaunchDir: pricingPl, storyCheck: false }), /prelaunch page missing from the output \(AC-3\): \/pricing\//)).toBe(true);

    const noPage = tree((_, r) => fs.rmSync(path.join(r, 'uk/pass'), { recursive: true }));
    expect(hit(run(noPage, { prelaunchDir: pl, storyCheck: false }), /prelaunch page missing from the output \(AC-3\): \/uk\/pass\//)).toBe(true);

    const hl = tree((w) => w('pass/index.html', page('en', { links: links('/pass/').replace('hreflang="es" href="https://time2fest.com/es/pass/"', 'hreflang="es" href="https://time2fest.com/es/x/"') })));
    expect(hit(run(hl, { prelaunchDir: pl, storyCheck: false }), /canonical\/hreflang differ from prelaunch \(AC-13\): \/pass\//)).toBe(true);

    const st = tree((w) => w('es/country/japan/index.html', page('es', { links: links('/country/japan/'), body: story('Otro') })));
    // Порівняння історії (AC-30) — лише в збірці int (типово увімкнене).
    expect(hit(run(st, { prelaunchDir: pl }), /story text of \/es\/country\/japan\/index\.html differs/)).toBe(true);
    // AC-30 is for the int build only: the prod flavor exports the country page as a client shell without the story.
    const shell = tree((w) => w('es/country/japan/index.html', page('es', { links: links('/country/japan/'), body: 'Mostramos el programa' })));
    expect(run(shell, { prelaunchDir: pl, storyCheck: false })).toEqual([]);
    expect(hit(run(shell, { prelaunchDir: pl }), /story text .* differs/)).toBe(true);
  });

  it('NFR-1: the TranslateGate 4-language greeting is skipped only as that literal; the same string elsewhere in the file is a leak', () => {
    const controlStrings = { fr: ['Bonne année\u00a0!'], en: [], uk: [], es: [] };
    const gate = '{uk:"З Новим роком!",en:"Happy New Year!",es:"¡Feliz Año Nuevo!",fr:"Bonne année\u00a0!"}';
    expect(run(tree((w) => w('_next/static/chunks/a.js', `x=(0,a.K)(${gate})`)), { controlStrings })).toEqual([]);
    const alsoElsewhere = tree((w) => w('es/_next/static/chunks/a.js', `x=(0,a.K)(${gate});y="Bonne année\u00a0!"`));
    expect(hit(run(alsoElsewhere, { controlStrings }), /fr string «Bonne année.!» found in a es file/)).toBe(true);
    const partial = tree((w) => w('_next/static/chunks/a.js', 'x={en:"Happy New Year!",fr:"Bonne année\u00a0!"}'));
    expect(hit(run(partial, { controlStrings }), /fr string/)).toBe(true);
  });

  it('NFR-1: a control string of another catalog inside a locale file is reported', () => {
    const controlStrings = { uk: ['Тільки українська фраза'], es: ['Frase solo española'], en: [], fr: [] };
    expect(run(tree(), { controlStrings })).toEqual([]);
    const r = tree((w) => w('fr/_next/static/chunks/a.js', 'x="Frase solo española"'));
    expect(hit(run(r, { controlStrings }), /NFR-1: es string «Frase solo española» found in a fr file/)).toBe(true);
    const own = tree((w) => w('es/_next/static/chunks/a.js', 'x="Frase solo española"'));
    expect(run(own, { controlStrings })).toEqual([]);
    const root = tree((w) => w('_next/static/chunks/a.js', '"\\u0422"+"Тільки українська фраза"'));
    expect(hit(run(root, { controlStrings }), /uk string .* found in a en file/)).toBe(true);
  });

  it('helpers: controlStringsFrom picks unique ≥12-char values of the named namespaces', () => {
    const cs = controlStringsFrom({
      uk: { menu: { a: 'Українська фраза один', b: 'Спільне значення тут' }, other: { x: 'Поза переліком значень' } },
      en: { menu: { a: 'English phrase one', b: 'Спільне значення тут', c: 'short' } },
    });
    expect(cs.uk).toEqual(['Українська фраза один']);
    expect(cs.en).toEqual(['English phrase one']);
  });

  it('helpers: linkSets, pageMeta, storyText', () => {
    const h = page('es', { links: links('/pass/'), title: 'A &amp; B' });
    expect(linkSets(h).canonical).toEqual(['https://time2fest.com/pass/']);
    expect(linkSets(h).alternate).toHaveLength(5);
    expect(pageMeta(h)).toMatchObject({ lang: 'es', title: 'A & B', robots: 'noindex, nofollow' });
    expect(storyText('<div data-country-story=""><p>a</p><p>b</p></div>')).toBe('a\n\nb');
    expect(storyText('<p>none</p>')).toBeNull();
  });
});

describe('NFR-1 chunk leaks (A2)', () => {
  const chunkStrings = { uk: ['Тільки українське довге речення інтерфейсу'], es: ['Frase larga solo española de la interfaz'], fr: ['Phrase longue uniquement française'] };

  it('a clean tree passes; each foreign catalog string inside a JS chunk of en/es/fr is reported', () => {
    expect(run(tree(), { chunkStrings })).toEqual([]);
    const uk = tree((w) => w('_next/static/chunks/a.js', 'x="Тільки українське довге речення інтерфейсу"'));
    expect(hit(run(uk, { chunkStrings }), /NFR-1 chunk leak: uk string .* found in a en JS chunk: \/_next\/static\/chunks\/a\.js/)).toBe(true);
    const es = tree((w) => w('fr/_next/static/chunks/a.js', 'x="Frase larga solo española de la interfaz"'));
    expect(hit(run(es, { chunkStrings }), /es string .* found in a fr JS chunk/)).toBe(true);
    const fr = tree((w) => w('es/_next/static/chunks/a.js', 'x="Phrase longue uniquement française"'));
    expect(hit(run(fr, { chunkStrings }), /fr string .* found in a es JS chunk/)).toBe(true);
  });

  it('own-locale strings, uk chunks and non-chunk files are not chunk leaks', () => {
    const t = tree((w) => {
      w('es/_next/static/chunks/a.js', 'x="Frase larga solo española de la interfaz"');
      w('uk/_next/static/chunks/a.js', 'x="Phrase longue uniquement française"');
      w('notes.txt', 'Frase larga solo española de la interfaz');
    });
    expect(run(t, { chunkStrings })).toEqual([]);
  });

  it('chunkStringsFrom picks long unique strings of uk/es/fr only', () => {
    const cs = chunkStringsFrom({
      uk: { a: { x: 'Довге українське речення для перевірки тут', y: 'коротке' }, b: 'Спільне довге значення для всіх каталогів' },
      es: { a: 'Una frase española bastante larga para comprobar', b: 'Спільне довге значення для всіх каталогів' },
      en: { a: 'A long English sentence that must not be an owner' },
    });
    expect(cs.uk).toEqual(['Довге українське речення для перевірки тут']);
    expect(cs.es).toEqual(['Una frase española bastante larga para comprobar']);
    expect(cs.en).toBeUndefined();
  });
});

describe('scripts/site/check.mjs — the build for the domain (SPEC-22b M2, `--flavor prod`)', { timeout: 60_000 }, () => {
  const OPEN = ['/', '/pass/', '/country/japan/', '/country/united-arab-emirates/'];
  const DOMAIN_HEADERS =
    "/*\n  Referrer-Policy: x\n/media/*\n  Cache-Control: public, max-age=86400\n/*\n  Strict-Transport-Security: max-age=31536000\n  X-Content-Type-Options: nosniff\n  Content-Security-Policy: frame-ancestors 'self'\n";
  /** The mini tree as the domain build: open pages indexable, domain files. */
  const domainTree = (mutate?: (w: (rel: string, text: string) => void, root: string) => void) =>
    tree((w, root) => {
      w('_headers', DOMAIN_HEADERS);
      w('robots.txt', 'User-agent: *\nAllow: /\n\nSitemap: https://time2fest.com/sitemap.xml\n');
      w('sitemap.xml', '<urlset/>');
      w('_redirects', '/old/ /pass/ 301\n');
      for (const l of LOCALES)
        for (const p of OPEN)
          w(`${prefix(l)}${p.slice(1)}index.html`, page(l, { robots: 'index, follow', links: links(p), title: l === 'fr' && p === '/country/japan/' ? 'Japon' : undefined }));
      mutate?.(w, root);
    });
  const runIndex = (root: string) => run(root, { index: true, openPaths: OPEN });

  it('a valid domain tree passes', () => {
    expect(runIndex(domainTree())).toEqual([]);
  });

  it('an open page with noindex and a closed page without it are reported', () => {
    const open = domainTree((w) => w('es/pass/index.html', page('es', { links: links('/pass/') })));
    expect(hit(runIndex(open), /open page has noindex \(SPEC-22b M2\): \/es\/pass\//)).toBe(true);
    const closed = domainTree((w) => w('uk/login/index.html', page('uk', { robots: 'index, follow' })));
    expect(hit(runIndex(closed), /closed page without noindex \(SPEC-22b M2\): \/uk\/login\//)).toBe(true);
  });

  it('missing domain files and a leftover X-Robots-Tag are reported', () => {
    const r = domainTree((w, root) => {
      w('_headers', '/*\n  X-Robots-Tag: noindex\n');
      fs.rmSync(path.join(root, 'sitemap.xml'));
      w('robots.txt', 'User-agent: *\nDisallow: /\n');
      w('_redirects', '/uk/pricing/ /uk/pass/ 301\n');
    });
    const errors = runIndex(r);
    for (const re of [/still sets X-Robots-Tag/, /lacks Strict-Transport-Security/, /lacks \/media\/\*/, /robots\.txt must allow/, /no sitemap\.xml/, /_redirects redirects \/pricing/])
      expect(hit(errors, re), String(re)).toBe(true);
  });

  it('with --prelaunch: title, robots, Open Graph and JSON-LD must equal the prelaunch page', () => {
    const og = '<meta property="og:title" content="Pass">';
    const ld = '<script type="application/ld+json">{"@type":"BreadcrumbList"}</script>';
    const pl = domainTree((w) => w('pass/index.html', page('en', { robots: 'index, follow', links: links('/pass/') + og + ld })));
    const same = domainTree((w) => w('pass/index.html', page('en', { robots: 'index, follow', links: links('/pass/') + og + ld })));
    expect(run(same, { index: true, openPaths: OPEN, prelaunchDir: pl, storyCheck: false })).toEqual([]);
    const differ = domainTree((w) => w('pass/index.html', page('en', { title: 'Other', robots: 'index, follow', links: links('/pass/') })));
    const errors = run(differ, { index: true, openPaths: OPEN, prelaunchDir: pl, storyCheck: false });
    expect(hit(errors, /title differs from prelaunch \(SPEC-22b M2\): \/pass\//)).toBe(true);
    expect(hit(errors, /Open Graph\/Twitter differ from prelaunch/)).toBe(true);
    expect(hit(errors, /JSON-LD differs from prelaunch/)).toBe(true);
  });
});

// SPEC-25 W13: checker of the assembled full-site output.
//   node scripts/site/check.mjs <outDir> [--prelaunch <out-prelaunch>] [--locales en,uk,es,fr] [--flavor int|prod|…]
// Exit 1 with a list of failures. Rules (AC → check):
//   AC-1/2/3/5  every [А2] page × 4 locales exists, every country at /country/<urlSlug>/, no `/country/<catalog slug>/`,
//               404.html at each locale root, no unexpected pages (extras allowed: /404/);
//   AC-6        nothing under /en/;
//   AC-3        --prelaunch: every prelaunch HTML path exists in the output (/pricing/ is a page in both, SPEC-22b);
//   AC-13       --prelaunch: canonical and hreflang link sets equal on every shared page;
//   AC-30       --prelaunch, int build only (no --flavor or --flavor int): the /es/country/japan/ story text equals the
//               prelaunch page's (the prod flavor reads the catalog from data/ and exports the country page as a client
//               shell, so there is no story in its HTML to compare);
//   AC-1/AC-8/AC-16/AC-18/AC-19 (SPEC-24) `cfg.zoneCountries`: every zone/region page × locales exists; the base page of a multi-zone
//               country is a noindex fallback with canonical to the main zone page and no hreflang; zone pages without an own kit have no
//               hreflang; no `<a href>` points to a multi-zone base or carries `?zone=`;
//   AC-8        <html lang> = address language;
//   AC-14/15    private pages: noindex and no hreflang; every HTML has noindex; root _headers has X-Robots-Tag: noindex;
//   SPEC-22b M2 `cfg.index` (--flavor prod, the build for the domain): instead of the line above — the open pages of the
//               sitemap (`openPaths`) carry no noindex, every other page does; `_headers` has no X-Robots-Tag but has the
//               security headers and the /media/* cache; robots.txt (with the sitemap) and sitemap.xml exist and
//               _redirects has no /pricing rule (it is a page); with --prelaunch also title, description, robots, Open Graph and
//               JSON-LD equal the prelaunch page's;
//   AC-16/24    en/es/fr: no Cyrillic in title/description nor anywhere in HTML (allowlist: switcher self-names, the
//               "other languages" block); /fr/country/japan/ title has «Japon»;
//   NFR-1       20 control strings per catalog never occur in the files of another locale;
//   NFR-1 chunks 4 long UI strings of the uk/es/fr catalogs never occur in the JS chunks of the en/es/fr builds
//               (en root `_next/`, `/es/_next/`, `/fr/_next/`) — catches a bundled foreign catalog.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gamesLeaks } from '../games/isolation.mjs';
import { FULL_SITE_STATIC_ROUTES, openRoutes } from '../prelaunch/seo-files.mjs';
import { countryPageModels } from '../prelaunch/zone-pages.mjs';

const LOCALES = ['en', 'uk', 'es', 'fr'];
const PREFIXED = ['uk', 'es', 'fr'];
const TEXT_EXT = /\.(html|js|css|txt|json|mjs)$/;
const CYR = /[\u0400-\u04FF]/;

/** Pages of [А2] (path without locale), besides `/country/<urlSlug>/`. */
export const PAGE_PATHS = [
  '/', '/before/', '/countries/', '/room/', '/schedule/', '/s/', '/passport/', '/rating/', '/tv/', '/tv-info/',
  '/login/', '/signup/', '/account/', '/pass/', '/gift/', '/streamer/', '/apply/', '/my-gifts/', '/survey/',
  '/terms/', '/privacy/', '/refunds/', '/rules/', '/cookies/', '/credits/', '/help/', '/pricing/', '/about/',
  '/games/', '/games/scene/', '/games/new-year-order/', '/games/temperature/', '/games/weather/',
];
// `/apply/` - заявка стримера (2026-12-26): закрита, лише з реклами.
// `/streamer/` - запрошення стрімера (SPEC-27): закрита, код у шляху.
// `/gift/` — сторінка друга з подарунком (SPEC-26): закрита, токен лише у фрагменті адреси.
export const PRIVATE_PATHS = ['/login/', '/signup/', '/account/', '/schedule/', '/s/', '/passport/', '/tv/', '/gift/', '/streamer/', '/apply/', '/my-gifts/', '/survey/'];
export const ALLOWED_EXTRA_PAGES = ['/404/'];
/**
 * NFR-1 control strings that are legitimately data in other locales: a country's local greeting and the canned chat
 * translations («¡Feliz Año Nuevo!» is shown in the en/fr builds as Spain's greeting, «Bonne année !» as France's). Exact strings
 * only, so a real leak of a wrong-locale UI catalog (20 other strings per catalog) is still caught.
 */
export const DATA_STRINGS = ['¡Feliz Año Nuevo!', 'Bonne année !'];
/**
 * NFR-1 exceptions bound to their context: inside a file, a foreign string is skipped only where it sits in the named
 * construct (the matches are cut out before the search), so the same string anywhere else in that file is still a leak.
 * - `components/chat/parts/TranslateGate.tsx` FALLBACK: the «Happy New Year» of the chat-translation example is an inline
 *   4-language literal resolved at runtime by `inSiteLocale` (lib/i18n/siteLocale.ts), so every build carries all four
 *   values; it is one greeting, not a bundled catalog.
 */
export const CONTEXT_EXCEPTIONS = [
  {
    source: 'components/chat/parts/TranslateGate.tsx (inSiteLocale greeting)',
    context: /\{\s*uk\s*:\s*(["'])З Новим роком!\1\s*,\s*en\s*:\s*\1Happy New Year!\1\s*,\s*es\s*:\s*\1¡Feliz Año Nuevo!\1\s*,\s*fr\s*:\s*\1Bonne année[\u00a0 ]!\1\s*\}/g,
  },
];
/** `text` without the constructs of CONTEXT_EXCEPTIONS. */
export function withoutExceptions(text, exceptions = CONTEXT_EXCEPTIONS) {
  return exceptions.reduce((t, e) => t.replace(e.context, ''), text);
}
/** Cyrillic that may stay on en/es/fr pages: the switcher's own names of the Ukrainian language. */
export const CYRILLIC_ALLOW = ['Українська', 'УКР'];

const toPosix = (p) => p.split(sep).join('/');
const localeOf = (rel) => (PREFIXED.includes(rel.split('/')[0]) ? rel.split('/')[0] : 'en');
const pathOf = (rel) => {
  const noLocale = PREFIXED.includes(rel.split('/')[0]) ? rel.split('/').slice(1).join('/') : rel;
  return `/${noLocale}`.replace(/index\.html$/, '');
};

function walk(dir) {
  const acc = [];
  const rec = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) rec(p);
      else acc.push(toPosix(relative(dir, p)));
    }
  };
  if (existsSync(dir)) rec(dir);
  return acc.sort();
}

function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*"([^"]*)"/g)) out[m[1].toLowerCase()] = m[2];
  return out;
}
const tagsOf = (html, name) => [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi'))].map((m) => attrs(m[0]));
const unescapeHtml = (s) =>
  s.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Canonical + hreflang sets of an HTML document. */
export function linkSets(html) {
  const links = tagsOf(html, 'link');
  const canonical = links.filter((l) => /\bcanonical\b/i.test(l.rel ?? '')).map((l) => l.href).sort();
  const alternate = links
    .filter((l) => /\balternate\b/i.test(l.rel ?? '') && l.hreflang)
    .map((l) => `${l.hreflang}=${l.href}`)
    .sort();
  return { canonical, alternate };
}

export function pageMeta(html) {
  const title = unescapeHtml(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '');
  const metas = tagsOf(html, 'meta');
  const meta = (name) => metas.find((m) => (m.name ?? m.property ?? '').toLowerCase() === name)?.content ?? '';
  return {
    lang: /<html\b[^>]*\blang="([^"]*)"/i.exec(html)?.[1] ?? null,
    title,
    description: unescapeHtml(meta('description')),
    robots: meta('robots').toLowerCase(),
  };
}

/** Head tags compared with the prelaunch page in the domain build (SPEC-22b M2): Open Graph, Twitter, JSON-LD. */
export function headTags(html) {
  const head = /<head\b[\s\S]*?<\/head>/i.exec(html)?.[0] ?? html;
  const og = tagsOf(head, 'meta')
    .filter((m) => /^(og|twitter):/.test(m.property ?? m.name ?? ''))
    .map((m) => `${m.property ?? m.name}=${unescapeHtml(m.content ?? '')}`)
    .sort();
  const ld = [...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).sort();
  return { og, ld };
}

/** Paragraphs of the «Як <країна> зустрічає Новий рік» story (`data-country-story`), as plain text. */
export function storyText(html) {
  const at = html.indexOf('data-country-story');
  if (at < 0) return null;
  const rest = html.slice(at);
  const end = rest.search(/<ul\b|<\/section>/i);
  const part = end < 0 ? rest : rest.slice(0, end);
  const paras = [...part.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => unescapeHtml(m[1].replace(/<[^>]+>/g, '')).trim());
  return paras.length ? paras.join('\n\n') : null;
}

/** URL text is not UI text: Wikimedia Commons file names in credits carry Cyrillic in hrefs and as visible link text. */
const URL_ATTR = /\s(?:href|src|srcset|data-href|data-src|action|cite|poster)\s*=\s*"[^"]*"/gi;
const URL_TOKEN = /(?:https?:)?\/\/[^\s<>"'`]+/gi;
export const stripUrls = (html) => html.replace(URL_ATTR, '').replace(URL_TOKEN, '');

const stripAllowed = (html) => {
  let s = stripUrls(html).replace(/<p\b[^>]*data-legal-langs[^>]*>[\s\S]*?<\/p>/gi, '');
  for (const w of CYRILLIC_ALLOW) s = s.split(w).join('');
  return s;
};

/**
 * @param {string} outDir
 * @param {{
 *   countries: { slug: string, urlSlug?: string }[],
 *   pages?: string[], privatePaths?: string[], locales?: string[],
 *   prelaunchDir?: string,
 *   controlStrings?: Record<string, string[]>,
 * }} cfg
 * @returns {string[]} failures
 */
export function checkOutput(outDir, cfg) {
  const errors = [];
  const err = (m) => errors.push(m);
  const locales = cfg.locales ?? LOCALES;
  const pages = cfg.pages ?? PAGE_PATHS;
  const privatePaths = cfg.privatePaths ?? PRIVATE_PATHS;
  const files = walk(outDir);
  const fileSet = new Set(files);
  const prefix = (l) => (l === 'en' ? '' : `${l}/`);

  // ── pages ────────────────────────────────────────────────────────────────────────────────────────
  const urlSlugs = new Map(cfg.countries.map((c) => [c.slug, c.urlSlug || c.slug]));
  const goodCountry = new Set(urlSlugs.values());
  const badCountry = new Set([...urlSlugs].filter(([s, u]) => s !== u).map(([s]) => s).filter((s) => !goodCountry.has(s)));
  const expected = new Set();
  for (const l of locales) {
    for (const p of pages) expected.add(`${prefix(l)}${p.slice(1)}index.html`);
    for (const u of goodCountry) expected.add(`${prefix(l)}country/${u}/index.html`);
    for (const z of cfg.zoneCountries ?? []) for (const pg of z.pages) expected.add(`${prefix(l)}${pg.slice(1)}index.html`);
    expected.add(`${prefix(l)}404.html`);
  }
  for (const e of [...expected].sort()) if (!fileSet.has(e)) err(`missing page: /${e}`);

  const extras = new Set(ALLOWED_EXTRA_PAGES.flatMap((p) => locales.map((l) => `${prefix(l)}${p.slice(1)}index.html`)));
  const htmls = files.filter((f) => f.endsWith('.html') && !f.startsWith('_next/') && !f.split('/').some((s) => s.startsWith('_')) && !/(^|\/)__/.test(f));
  for (const f of htmls) {
    if (f.startsWith('en/')) {
      err(`page under /en/: /${f}`);
      continue;
    }
    const m = /^(?:(?:uk|es|fr)\/)?country\/([^/]+)\//.exec(f);
    if (m && badCountry.has(m[1]) && !expected.has(f)) {
      err(`country page at catalog slug (AC-5): /${f}`);
      continue;
    }
    if (!expected.has(f) && !extras.has(f)) err(`unexpected page: /${f}`);
  }

  // ── per page: lang, noindex, hreflang, Cyrillic ───────────────────────────────────────────────────
  const read = (rel) => readFileSync(join(outDir, rel), 'utf8');
  const html = new Map();
  for (const f of htmls) html.set(f, read(f));
  for (const [f, src] of html) {
    const l = localeOf(f);
    const { lang, title, description, robots } = pageMeta(src);
    if (lang !== l) err(`<html lang> is ${lang} but address language is ${l}: /${f}`);
    if (cfg.index) {
      const open = (cfg.openPaths ?? []).includes(pathOf(f)) && !f.endsWith('404.html');
      if (open && /noindex/.test(robots)) err(`open page has noindex (SPEC-22b M2): /${f}`);
      if (!open && !/noindex/.test(robots)) err(`closed page without noindex (SPEC-22b M2): /${f}`);
    } else if (!/noindex/.test(robots)) err(`no noindex meta robots (AC-15): /${f}`);
    if (privatePaths.includes(pathOf(f)) && linkSets(src).alternate.length) err(`private page has hreflang (AC-14): /${f}`);
    if (l !== 'uk') {
      if (CYR.test(title)) err(`Cyrillic in <title> (AC-24): /${f}`);
      if (CYR.test(description)) err(`Cyrillic in description (AC-24): /${f}`);
      const stripped = stripAllowed(src);
      const cyr = stripped.search(CYR);
      if (cyr >= 0) err(`Cyrillic in HTML (AC-24): /${f} …${stripped.slice(Math.max(0, cyr - 60), cyr + 40).replace(/\s+/g, ' ')}…`);
    }
  }
  // ── SPEC-24: zone pages, fallback base pages, link audit ──────────────────────────────────────────
  const zones = cfg.zoneCountries ?? [];
  const bases = new Set(zones.map((z) => `/country/${z.urlSlug}/`));
  const openZone = new Set(cfg.openZonePages ?? []);
  const origin = 'https://time2fest.com';
  for (const z of zones) {
    for (const l of locales) {
      const baseFile = `${prefix(l)}country/${z.urlSlug}/index.html`;
      const base = html.get(baseFile);
      if (base) {
        const { canonical, alternate } = linkSets(base);
        const want = `${origin}/${prefix(l)}${z.main.slice(1)}`;
        if (canonical.length !== 1 || canonical[0] !== want) err(`fallback base page canonical must be ${want} (AC-8): /${baseFile} has ${canonical.join(',')}`);
        if (alternate.length) err(`fallback base page has hreflang (AC-8): /${baseFile}`);
      }
      for (const pg of z.pages) {
        const f = `${prefix(l)}${pg.slice(1)}index.html`;
        const src = html.get(f);
        if (!src) continue;
        if (!openZone.has(pg) && linkSets(src).alternate.length) err(`zone page without own kit has hreflang (AC-16): /${f}`);
      }
    }
  }
  const bad = new Map();
  const firstFrom = new Map();
  for (const [file, src] of html) {
    for (const m of src.matchAll(/<a\s[^>]*?href="(\/[^"]*)"/g)) {
      const url = unescapeHtml(m[1]);
      const bare = url.split('#')[0].split('?')[0].replace(/^\/(uk|es|fr)(?=\/)/, '');
      // `?zone=` веде на пояс лише на сторінці країни; `/countries/?zone=` — фільтр списку країн («Усі країни поясу ›»).
      if (bare.startsWith('/country/') && /[?&]zone=/.test(url)) bad.set(`?zone= in ${url}`, (bad.get(`?zone= in ${url}`) ?? 0) + 1);
      else if (bases.has(bare)) {
        bad.set(`redirecting base ${url}`, (bad.get(`redirecting base ${url}`) ?? 0) + 1);
        if (!firstFrom.has(`redirecting base ${url}`)) firstFrom.set(`redirecting base ${url}`, file);
      }
    }
  }
  for (const [what, n] of bad) err(`internal link to a redirecting address (AC-18): ${what} (${n} pages${firstFrom.has(what) ? `, e.g. /${firstFrom.get(what)}` : ''})`);

  const jp = html.get('fr/country/japan/index.html');
  if (jp && !/Japon/.test(pageMeta(jp).title)) err(`/fr/country/japan/ title lacks «Japon»: ${pageMeta(jp).title}`);

  const headers = fileSet.has('_headers') ? read('_headers') : '';
  if (cfg.index) {
    if (/X-Robots-Tag/i.test(headers)) err('domain build: _headers still sets X-Robots-Tag (SPEC-22b M2)');
    for (const h of ['Strict-Transport-Security:', 'X-Content-Type-Options: nosniff', "frame-ancestors 'self'", '/media/*'])
      if (!headers.includes(h)) err(`domain build: _headers lacks ${h} (SPEC-22b M2)`);
    const robotsTxt = fileSet.has('robots.txt') ? read('robots.txt') : '';
    if (!/^Sitemap: https:\/\/time2fest\.com\/sitemap\.xml$/m.test(robotsTxt) || /Disallow: \/$/m.test(robotsTxt))
      err('domain build: robots.txt must allow all and name the sitemap (SPEC-22b M2)');
    if (!fileSet.has('sitemap.xml')) err('domain build: no sitemap.xml (SPEC-22b M2)');
    const redirects = fileSet.has('_redirects') ? read('_redirects') : '';
    if (/^(\/(?:uk|es|fr|en))?\/pricing\b/m.test(redirects)) err('domain build: _redirects redirects /pricing, but it is a page (SPEC-22b)');
  } else if (!/X-Robots-Tag:\s*noindex/i.test(headers)) err('root _headers lacks `X-Robots-Tag: noindex` (AC-15)');

  // ── prelaunch comparison ──────────────────────────────────────────────────────────────────────────
  if (cfg.prelaunchDir) {
    const plFiles = walk(cfg.prelaunchDir).filter((f) => f.endsWith('.html') && !f.startsWith('_next/') && !f.split('/').some((s) => s.startsWith('_')));
    for (const f of plFiles) {
      if (!fileSet.has(f)) {
        err(`prelaunch page missing from the output (AC-3): /${f}`);
        continue;
      }
      if (f.endsWith('404.html')) continue;
      const a = linkSets(readFileSync(join(cfg.prelaunchDir, f), 'utf8'));
      const b = linkSets(html.get(f) ?? read(f));
      if (JSON.stringify(a) !== JSON.stringify(b)) err(`canonical/hreflang differ from prelaunch (AC-13): /${f}\n    prelaunch: ${JSON.stringify(a)}\n    output:    ${JSON.stringify(b)}`);
      if (cfg.index) {
        const plSrc = readFileSync(join(cfg.prelaunchDir, f), 'utf8');
        const outSrc = html.get(f) ?? read(f);
        const pm = pageMeta(plSrc);
        const om = pageMeta(outSrc);
        for (const k of ['title', 'description', 'robots'])
          if (pm[k] !== om[k]) err(`${k} differs from prelaunch (SPEC-22b M2): /${f}\n    prelaunch: ${pm[k]}\n    output:    ${om[k]}`);
        const ph = headTags(plSrc);
        const oh = headTags(outSrc);
        if (JSON.stringify(ph.og) !== JSON.stringify(oh.og)) err(`Open Graph/Twitter differ from prelaunch (SPEC-22b M2): /${f}`);
        if (JSON.stringify(ph.ld) !== JSON.stringify(oh.ld)) err(`JSON-LD differs from prelaunch (SPEC-22b M2): /${f}`);
      }
    }
    const sf = 'es/country/japan/index.html';
    if (cfg.storyCheck !== false && existsSync(join(cfg.prelaunchDir, sf)) && html.has(sf)) {
      const a = storyText(readFileSync(join(cfg.prelaunchDir, sf), 'utf8'));
      const b = storyText(html.get(sf));
      if (a === null) err(`prelaunch /${sf} has no story to compare`);
      else if (a !== b) err(`story text of /${sf} differs from prelaunch (AC-30)`);
    }
  }

  // ── NFR-1: control strings of one catalog never in another locale's files ─────────────────────────
  if (cfg.controlStrings) {
    const owners = Object.keys(cfg.controlStrings);
    const dataStrings = cfg.dataStrings ?? DATA_STRINGS;
    for (const f of files.filter((x) => TEXT_EXT.test(x))) {
      const here = localeOf(f);
      const text = withoutExceptions(read(f), cfg.contextExceptions);
      for (const o of owners) {
        if (o === here) continue;
        for (const s of cfg.controlStrings[o]) {
          if (dataStrings.includes(s)) continue;
          if (text.includes(s) || text.includes(JSON.stringify(s).slice(1, -1))) err(`NFR-1: ${o} string «${s}» found in a ${here} file: /${f}`);
        }
      }
    }
  }

  // ── NFR-1 (chunks): a foreign catalog bundled into en/es/fr JS ────────────────────────────────────
  if (cfg.chunkStrings) {
    const owners = Object.keys(cfg.chunkStrings);
    const dataStrings = cfg.dataStrings ?? DATA_STRINGS;
    for (const f of files.filter((x) => /(^|\/)_next\/.+\.js$/.test(x))) {
      const here = localeOf(f);
      if (here === 'uk') continue;
      const text = withoutExceptions(read(f), cfg.contextExceptions);
      for (const o of owners) {
        if (o === here) continue;
        for (const s of cfg.chunkStrings[o]) {
          if (dataStrings.includes(s)) continue;
          if (text.includes(s) || text.includes(JSON.stringify(s).slice(1, -1))) err(`NFR-1 chunk leak: ${o} string «${s}» found in a ${here} JS chunk: /${f}`);
        }
      }
    }
  }
  // ── ігри не потрапляють на інші сторінки ──────────────────────────────────────────────────────────
  for (const e of gamesLeaks(files, read)) err(e);
  return errors;
}

/**
 * Chunk-leak strings: per catalog (uk, es, fr — en is the fallback layer and legitimately sits inside es/fr chunks) up to
 * `count` long (≥ `minLen` chars) UI sentences, no placeholders, present in that catalog only; any namespace.
 */
export function chunkStringsFrom(catalogs, { owners = ['uk', 'es', 'fr'], count = 4, minLen = 40 } = {}) {
  const flat = (obj, out = []) => {
    for (const v of Object.values(obj)) {
      if (v && typeof v === 'object') flat(v, out);
      else if (typeof v === 'string') out.push(v);
    }
    return out;
  };
  const flats = Object.fromEntries(Object.entries(catalogs).map(([l, c]) => [l, flat(c)]));
  const seen = new Map();
  for (const [l, f] of Object.entries(flats)) for (const v of f) seen.set(v, new Set([...(seen.get(v) ?? []), l]));
  const out = {};
  for (const o of owners) {
    const chr10 = String.fromCharCode(10);
    const uniq = [...new Set((flats[o] ?? []).filter((v) => v.length >= minLen && !/[{}<>]/.test(v) && !v.includes(chr10) && seen.get(v).size === 1 && !DATA_STRINGS.includes(v)))];
    const step = Math.max(1, Math.floor(uniq.length / count));
    out[o] = uniq.filter((_, i) => i % step === 0).slice(0, count);
  }
  return out;
}

/** Control strings: values ≥12 chars, no placeholders, present in one catalog only; namespaces rendered on every page. */
export function controlStringsFrom(catalogs, { namespaces = ['menu', 'nav', 'footer', 'header', 'common'], count = 20 } = {}) {
  const flat = (obj, p = '', out = {}) => {
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === 'object') flat(v, `${p}${k}.`, out);
      else if (typeof v === 'string') out[`${p}${k}`] = v;
    }
    return out;
  };
  const flats = Object.fromEntries(Object.entries(catalogs).map(([l, c]) => [l, flat(c)]));
  const all = new Map();
  for (const [l, f] of Object.entries(flats)) for (const v of Object.values(f)) all.set(v, new Set([...(all.get(v) ?? []), l]));
  const out = {};
  for (const [l, f] of Object.entries(flats)) {
    const cand = Object.keys(f)
      .filter((k) => namespaces.includes(k.split('.')[0]))
      .map((k) => f[k])
      .filter((v) => v.length >= 12 && !/[{}<>]/.test(v) && all.get(v).size === 1 && !DATA_STRINGS.includes(v));
    const uniq = [...new Set(cand)];
    const step = Math.max(1, Math.floor(uniq.length / count));
    out[l] = uniq.filter((_, i) => i % step === 0).slice(0, count);
  }
  return out;
}

async function main() {
  const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  const args = process.argv.slice(2);
  const flag = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
  const outDir = resolve(args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? '');
  if (!args.length || !existsSync(outDir)) {
    console.error('usage: node scripts/site/check.mjs <outDir> [--prelaunch <out-prelaunch>] [--locales en,uk,es,fr] [--flavor int|prod|…]');
    process.exit(2);
  }
  const readJson = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
  const catalog = readJson('data/countries.json').countries;
  const extras = readJson('data/prelaunch/countries.json').countries;
  const pages = await import(pathToFileURL(join(root, 'lib/prelaunch/pages.mjs')).href);
  const cfg = {
    zoneCountries: countryPageModels()
      .filter((m) => m.multi)
      .map((m) => ({ urlSlug: m.urlSlug, main: m.pages.find((p) => p.main).path, pages: m.pages.map((p) => p.path) })),
    openZonePages: openRoutes(LOCALES, true),
    countries: catalog.map((c) => ({ slug: c.slug, urlSlug: extras[c.iso]?.urlSlug })),
    privatePaths: pages.PRIVATE_ROUTES,
    locales: flag('--locales')?.split(',').filter(Boolean),
    prelaunchDir: flag('--prelaunch') ? resolve(flag('--prelaunch')) : undefined,
    storyCheck: (flag('--flavor') ?? 'int') === 'int',
    // SPEC-22b M2: the prod flavor is the build for the domain (indexable open pages, domain files).
    index: flag('--flavor') === 'prod',
    openPaths: openRoutes(LOCALES, true, FULL_SITE_STATIC_ROUTES),
    controlStrings: controlStringsFrom(Object.fromEntries(LOCALES.map((l) => [l, readJson(`messages/${l}.json`)]))),
    chunkStrings: chunkStringsFrom(Object.fromEntries(LOCALES.map((l) => [l, readJson(`messages/${l}.json`)]))),
  };
  const errors = checkOutput(outDir, cfg);
  if (errors.length) {
    console.error(`check:site — ${errors.length} problem(s):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log('check:site — OK');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

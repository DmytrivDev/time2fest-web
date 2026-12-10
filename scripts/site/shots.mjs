#!/usr/bin/env node
// SPEC-25 W41 (AC-51): full-page shots of every [А2] page in each locale for the owner's side-by-side check.
//   node scripts/site/shots.mjs --base http://127.0.0.1:4011 --out <dir> [--locales en,uk,es,fr] [--widths 375,1440] [--pages /,/pass/]
// Pages = `PAGE_PATHS` of scripts/site/check.mjs plus one representative country (`/country/japan/`). Locale prefixes as the
// assembled build: English at the root, the others under `/<l>/`. Files `<page>.<locale>.<width>.png` (page `/` = `home`,
// `/country/japan/` = `country-japan`), and `index.html`: one row per page and width, Ukrainian first, then en/es/fr beside it.
// Videos and the YouTube API are blocked (nothing plays). Needs the built site served (`serve-int`), e.g. the int build.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PAGE_PATHS } from './check.mjs';

export const ALL_LOCALES = ['uk', 'en', 'es', 'fr'];
export const REPRESENTATIVE_COUNTRY = '/country/japan/';

export const prefixOf = (locale) => (locale === 'en' ? '' : `/${locale}`);
export const addressOf = (locale, page) => `${prefixOf(locale)}${page}`;

/** `/` -> `home`, `/pass/` -> `pass`, `/country/japan/` -> `country-japan`. */
export function pageName(page) {
  const s = page.replace(/^\/|\/$/g, '').replace(/\//g, '-');
  return s === '' ? 'home' : s;
}
export const fileName = (page, locale, width) => `${pageName(page)}.${locale}.${width}.png`;

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Contact sheet: per page and width one row; the first column is uk, the others sit beside it. */
export function contactSheet(pages, locales, widths) {
  const order = [...locales].sort((a, b) => (a === 'uk' ? -1 : b === 'uk' ? 1 : ALL_LOCALES.indexOf(a) - ALL_LOCALES.indexOf(b)));
  const rows = [];
  for (const page of pages) {
    for (const w of widths) {
      const cells = order
        .map((l) => `<figure><figcaption>${l} ${esc(addressOf(l, page))}</figcaption><a href="${fileName(page, l, w)}"><img loading="lazy" src="${fileName(page, l, w)}" alt="${esc(`${pageName(page)} ${l} ${w}`)}"></a></figure>`)
        .join('');
      rows.push(`<section><h2>${esc(page)} <small>${w}px</small></h2><div class="row">${cells}</div></section>`);
    }
  }
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>SPEC-25 shots</title>
<style>body{font:14px system-ui;margin:16px;background:#111;color:#eee}h2{margin:24px 0 8px}h2 small{color:#999}
.row{display:flex;gap:12px;align-items:flex-start;overflow-x:auto}figure{margin:0;flex:none}figcaption{margin-bottom:4px;color:#aaa}
img{display:block;max-height:900px;width:auto;border:1px solid #333}</style><body><h1>Pages x locales (uk first)</h1>${rows.join('')}</body></html>`;
}

function parseArgs(argv) {
  const flag = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
  const list = (v, d) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : d);
  return {
    base: flag('--base'),
    out: flag('--out'),
    locales: list(flag('--locales'), ALL_LOCALES),
    widths: list(flag('--widths'), ['375', '1440']).map(Number),
    pages: list(flag('--pages'), [...PAGE_PATHS, REPRESENTATIVE_COUNTRY]),
  };
}

export async function run(argv) {
  const a = parseArgs(argv);
  if (!a.base || !a.out) {
    console.error('usage: shots.mjs --base <url> --out <dir> [--locales en,uk,es,fr] [--widths 375,1440] [--pages /,/pass/]');
    return 2;
  }
  const bad = a.locales.filter((l) => !ALL_LOCALES.includes(l));
  if (bad.length || a.widths.some((w) => !Number.isFinite(w) || w < 200)) {
    console.error(`bad --locales or --widths: ${bad.join(',') || a.widths.join(',')}`);
    return 2;
  }
  const out = resolve(a.out);
  mkdirSync(out, { recursive: true });
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  let shots = 0;
  const failed = [];
  try {
    for (const width of a.widths) {
      const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 812 : 900 }, timezoneId: 'Europe/Kyiv', locale: 'en-GB' });
      await ctx.route(/youtube(-nocookie)?\.com|ytimg\.com|googlevideo\.com/, (r) => r.abort());
      const page = await ctx.newPage();
      for (const locale of a.locales) {
        for (const p of a.pages) {
          const url = new URL(addressOf(locale, p), a.base).href;
          try {
            const res = await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
            if (!res || res.status() >= 400) throw new Error(`status ${res?.status()}`);
            await page.locator('main').first().waitFor({ timeout: 30_000 });
            await page.waitForTimeout(1500);
            await page.screenshot({ path: join(out, fileName(p, locale, width)), fullPage: true });
            shots++;
          } catch (e) {
            failed.push(`${locale} ${p} ${width}: ${String(e?.message ?? e).split('\n')[0]}`);
          }
        }
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  writeFileSync(join(out, 'index.html'), contactSheet(a.pages, a.locales, a.widths));
  console.log(`[shots] ${shots} files, ${failed.length} failed -> ${out}`);
  for (const f of failed) console.log(`[shots] FAILED ${f}`);
  return failed.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(await run(process.argv.slice(2)));

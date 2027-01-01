#!/usr/bin/env node
// SPEC-24 AC-28 (В17): the `demo-unchanged` job compares the demo build of this ref with master. Differences are allowed
// ONLY on the paths below (and the route-share pages, 2026-12-18); everything else must match. The one place that lists them.
//   node scripts/site/demo-allow.mjs paths <paths-base.txt> <paths-head.txt>   (page lists, `find` output)
//   node scripts/site/demo-allow.mjs css <css-base.json> <css-head.json> [<base-out> <head-out>]   (css-fingerprint output)
// With the two build folders, link differences outside the allow-list still pass when the CSS itself is the same
// (2026-12-18, route-share): Turbopack merges page CSS into shared chunks, so a new style on one page renames the
// shared chunk on every page. Then the rules are compared: nothing changed or removed, only new CSS modules added,
// the same order on every page (`compareCssContent`).
// Exit 1 when a difference is outside the allow-list; allowed differences are printed and do not fail.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { countryPageModels } from '../prelaunch/zone-pages.mjs';
import { compareCssContent, compareFingerprints } from './css-fingerprint.mjs';

/**
 * Countries with several zones: their base address and every zone page changed (SPEC-24). Both slugs: the site's `urlSlug`
 * and the catalog `slug` (`data/countries.json`), which the demo build uses in its addresses (`/country/ssha/texas/`).
 */
export const multiZoneSlugs = () => {
  const catalog = JSON.parse(readFileSync(new URL('../../data/countries.json', import.meta.url), 'utf8'));
  const list = Array.isArray(catalog) ? catalog : catalog.countries;
  const catalogSlug = new Map(list.map((c) => [c.iso, c.slug]));
  return countryPageModels()
    .filter((c) => c.multi)
    .flatMap((c) => [c.urlSlug, catalogSlug.get(c.iso)].filter(Boolean));
};

/** Is the (page or file) path one that may differ from master? Accepts `./x`, `/x`, with or without a `/uk` prefix. */
export function isAllowed(path, slugs = multiZoneSlugs()) {
  const p = '/' + path.replace(/^\.?\/+/, '').replace(/^(uk|en|es|fr)\//, '');
  const base = p.split('/').pop() ?? '';
  if (/^sitemap/i.test(base) || base === '_redirects') return true;
  // «Поділитися маршрутом» (рішення власника 2026-12-18): нова сторінка чужого графіка `/s/` і кнопки й вікно на
  // «Моєму графіку» — навмисна зміна демо.
  if (/^\/s\/(index\.html)?$/.test(p) || /^\/schedule\/(index\.html)?$/.test(p)) return true;
  // SPEC-26 (2026-12-19): пас у подарунок — нова закрита сторінка друга `/gift/` (на master її немає). Стилі подарунка —
  // окремий модуль `components/gift/gift.module.css`, тож решта сторінок відрізняється лише новим модулем CSS (`css`).
  if (/^\/gift(\/|$)/.test(p)) return true;
  // SPEC-27 (2026-12-23): нова закрита сторінка запрошення стрімера `/streamer/`.
  if (/^\/streamer(\/|$)/.test(p)) return true;
  // 2026-12-26: нова закрита сторінка заявки стримера `/apply/`.
  if (/^\/apply(\/|$)/.test(p)) return true;
  // 2027-01-01: нова закрита сторінка «Мої подарунки» `/my-gifts/`.
  if (/^\/my-gifts(\/|$)/.test(p)) return true;
  // 2027-01-01: нова закрита сторінка опитування `/survey/`.
  if (/^\/survey(\/|$)/.test(p)) return true;
  const m = /^\/country\/([^/]+)(?:\/|$)/.exec(p);
  return !!m && slugs.includes(m[1]);
}

const lines = (file) => readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);

/** Differences of two sorted path lists: `only in A: path` / `only in B: path`. */
export function diffPaths(a, b) {
  const sa = new Set(a);
  const sb = new Set(b);
  return [...a.filter((x) => !sb.has(x)).map((x) => `only in A: ${x}`), ...b.filter((x) => !sa.has(x)).map((x) => `only in B: ${x}`)];
}

function report(diffs, slugs) {
  const allowed = diffs.filter((d) => isAllowed(d.replace(/^[^:]+:\s*/, ''), slugs));
  const rest = diffs.filter((d) => !allowed.includes(d));
  console.log(`allowed differences (multi-zone country pages, sitemap*, _redirects, SPEC-26 /gift/): ${allowed.length}`);
  if (rest.length) {
    console.log(rest.join('\n'));
    console.log(`${rest.length} difference(s) outside the allow-list`);
    return 1;
  }
  console.log('no differences outside the allow-list');
  return 0;
}

function main(argv) {
  const [kind, a, b] = argv;
  const slugs = multiZoneSlugs();
  if (kind === 'paths' && a && b) return report(diffPaths(lines(a), lines(b)), slugs);
  if (kind === 'css' && a && b) {
    const [fa, fb] = [JSON.parse(readFileSync(a, 'utf8')), JSON.parse(readFileSync(b, 'utf8'))];
    const code = report(compareFingerprints(fa, fb), slugs);
    const [baseOut, headOut] = argv.slice(3);
    if (code === 0 || !baseOut || !headOut) return code;
    const content = compareCssContent(baseOut, headOut, fa, fb);
    console.log(content.lines.join('\n'));
    console.log(content.ok ? 'link differences are chunk regrouping only: CSS rules are the same' : 'CSS rules differ');
    return content.ok ? 0 : 1;
  }
  console.error('usage: demo-allow.mjs paths <base.txt> <head.txt> | css <base.json> <head.json>');
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main(process.argv.slice(2)));

#!/usr/bin/env node
// CSS fingerprint of a static export: per HTML page, the ordered list of
// <link rel="stylesheet"> hrefs and inline <style> hashes.
//   node scripts/site/css-fingerprint.mjs <outDir> [--strip-prefix /uk] [--out file.json]
//   node scripts/site/css-fingerprint.mjs --compare a.json b.json   (exit 1 on any difference)
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cssRuleParts, htmlElements, orderConflict } from './css-order-conflict.mjs';

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, acc);
    else if (name.endsWith('.html')) acc.push(p);
  }
  return acc;
}

function stripPrefix(value, prefix) {
  if (!prefix) return value;
  if (value === prefix) return '/';
  return value.startsWith(prefix + '/') ? value.slice(prefix.length) : value;
}

export function fingerprintHtml(html, prefix = '') {
  const items = [];
  const re = /<link\b[^>]*>|<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[0];
    if (/^<link/i.test(tag)) {
      if (!/rel=["']stylesheet["']/i.test(tag)) continue;
      const href = /href=["']([^"']+)["']/i.exec(tag);
      if (href) items.push(stripPrefix(href[1], prefix));
    } else {
      items.push('style:' + createHash('sha1').update(m[1] ?? '').digest('hex').slice(0, 12));
    }
  }
  return items;
}

export function fingerprintDir(dir, prefix = '') {
  const result = {};
  for (const file of walk(dir)) {
    const key = stripPrefix('/' + relative(dir, file).split(sep).join('/'), prefix);
    result[key] = fingerprintHtml(readFileSync(file, 'utf8'), prefix);
  }
  return Object.fromEntries(Object.entries(result).sort(([a], [b]) => (a < b ? -1 : 1)));
}

export function compareFingerprints(a, b) {
  const diffs = [];
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!(key in a)) diffs.push(`only in B: ${key}`);
    else if (!(key in b)) diffs.push(`only in A: ${key}`);
    else if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) diffs.push(`differs: ${key}`);
  }
  return diffs.sort();
}

function main(argv) {
  const ci = argv.indexOf('--compare');
  if (ci >= 0) {
    const [fa, fb] = [argv[ci + 1], argv[ci + 2]];
    const diffs = compareFingerprints(JSON.parse(readFileSync(fa, 'utf8')), JSON.parse(readFileSync(fb, 'utf8')));
    if (diffs.length) {
      console.log(diffs.join('\n'));
      console.log(`${diffs.length} page(s) differ`);
      return 1;
    }
    console.log('identical');
    return 0;
  }
  const flag = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
  const dir = argv.find((a, i) => !a.startsWith('--') && !['--strip-prefix', '--out'].includes(argv[i - 1]));
  if (!dir) {
    console.error('usage: css-fingerprint.mjs <outDir> [--strip-prefix /uk] [--out file.json] | --compare a.json b.json');
    return 2;
  }
  const json = JSON.stringify(fingerprintDir(dir, flag('--strip-prefix') ?? ''), null, 1);
  if (flag('--out')) writeFileSync(flag('--out'), json + '\n');
  else process.stdout.write(json + '\n');
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main(process.argv.slice(2)));

/**
 * CSS rules of a stylesheet as flat strings with their @-rule context (`@media (...) .a{...}`), whitespace
 * normalised. Used to tell a chunk regrouping (same rules, other file names) from a real change of styles.
 */
export function cssRules(css) {
  return cssRuleParts(css).map((r) => r.text);
}

/**
 * CSS-module prefixes in a rule (`.j2N0uG_hero` → `j2N0uG`). A hash that starts with a digit gets a leading `_`
 * (`._5GJmEG_choice` → `_5GJmEG`, SPEC-26 gift.module.css): without it such a module was never seen as new.
 * The hash is base64url, so it may contain `_` itself (`.wb_WdG_tablet` → `wb_WdG`, 2026-12-23).
 * A digit after a leading `-` is escaped in CSS (`.-\36 p07a_pending` → `-6p07a`, as in the HTML, 2026-12-27).
 * A module's `@keyframes` carry the same prefix (`@keyframes RafjGW_gift-flash` → `RafjGW`): they belong to that module.
 */
export const modulePrefixes = (rule) =>
  [...rule.replace(/\\3(\d) /g, '$1').matchAll(/(?:\.|@keyframes\s+)(_?[A-Za-z0-9_-]{6})_[A-Za-z]/g)].map((m) => m[1]);

/** Rules per page: the page's stylesheets read from the build folder, in link order. `parts` collects rule text → structure. */
function pageRules(outDir, fp, cache, parts) {
  const res = {};
  for (const [page, items] of Object.entries(fp)) {
    res[page] = items.flatMap((href) => {
      if (href.startsWith('style:')) return [href];
      if (!cache.has(href)) {
        let css = '';
        try {
          css = readFileSync(join(outDir, href.split('?')[0]), 'utf8');
        } catch {
          css = 'missing:' + href;
        }
        const list = cssRuleParts(css);
        for (const r of list) if (!parts.has(r.text)) parts.set(r.text, r);
        cache.set(href, list.map((r) => r.text));
      }
      return cache.get(href);
    });
  }
  return res;
}

/**
 * One page, one file (2026-12-24): the zone list swatch repeats the size `.t2f-zm-sw` gives it anyway (22 x 14, radius 3), so the
 * look no longer depends on the order of the two style files. The page looks the same; only the text of the rule changed.
 */
const SAME_LOOK = /^\.[\w-]+_sw\{border-radius:(?:\.375rem;width:1\.75rem;height:1\.125rem|\.1875rem;width:1\.375rem;height:\.875rem)\}$/;

/**
 * One header and one menu (2026-12-24): styles of the deleted second menu are gone, and the shared rules lost its selectors.
 * No element uses these classes.
 */
const OLD_MENU = /_(?:langDesktop|menuWrap|menuPop|menuPopOpen|menuSheet|menuLangTitle|menuContent|menuSocial)\b/;
const WITHOUT_OLD_MENU =
  /^(?:\.[\w-]+_langWrap\{position:relative\}|@media \(prefers-reduced-motion:reduce\) \.[\w-]+_langPop,\.[\w-]+_langPopOpen,\.[\w-]+_langChevron,\.[\w-]+_hint\{transition:none\})$/;

/** The party mode countdown of the site has a style file of its own (2026-12-24): rules under an attribute the demo never sets are gone. */
const OLD_TV = /\[data-tv-prelaunch\]/;

/**
 * Smooth scrolling of the site's own pages (`components/prelaunch/site.module.css`), moved to a lazy file with its module
 * (2027-01-01). It waits for `[data-locale]`, which only the site's page frame sets: no page of the demo has it.
 */
const SITE_SCROLL = /:has\(\[data-locale\]\)\{scroll-behavior:smooth\}$/;

/** The margin reset of the pre-holiday page (2026-12-24): it was stronger than the classes of the blocks and ate their margins. */
const OLD_RESET = /_page :is\(h1,h2,h3,p\):where\(/;

/** Utilities no source file uses any more, so Tailwind does not make them (2026-12-24: `pt-8` was only on the country page of the site). */
const UNUSED_UTILITY = /^@layer utilities \.pt-8\{/;

/** Classes of the full site only: the same rule with its class doubled, so it wins whatever the order of the style files is (2026-12-24). */
const DOUBLED = /^\.([\w-]+_(?:menuLang|site|deskSched))(?:\.\1)?\{/;

/** SPEC-27 (2026-12-23): new rules of the Streamer Pass inside existing style files; every other rule must stay as on master. */
const SPEC27_ADDED =
  /^(?:@media [^)]*\) )?(?:\.t2f-seg-count\b|\.[\w-]+_streamer[A-Z]\w*|\.[\w-]+_choice\[data-options="3"\]|\.t2f-chat-head:has\(\.t2f-seg-item:nth-child\(3\)\))|^@layer utilities \.opacity-0\{opacity:0\}$/;

/**
 * CSS modules that left the stylesheets linked by the pages but are whole in the head build (2026-12-24): the bundler gave them
 * a file of their own, which loads together with the lazy chunk that uses them. True only when every rule of the module that is
 * gone from the pages is in some CSS file of the head build, unchanged, and no page of either build carries its classes.
 */
function movedToLazy(gone, headPrefixes, baseDir, headDir) {
  const byModule = new Map();
  for (const r of gone) for (const m of modulePrefixes(r)) if (!headPrefixes.has(m)) byModule.set(m, [...(byModule.get(m) ?? []), r]);
  if (!byModule.size) return new Set();
  const css = new Set();
  const scan = (dir, head) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) scan(p, head);
      else if (/\.html$/.test(e.name)) {
        const text = readFileSync(p, 'utf8');
        for (const m of [...byModule.keys()]) if (text.includes(m + '_')) byModule.delete(m);
      } else if (head && /\.css$/.test(e.name)) for (const r of cssRuleParts(readFileSync(p, 'utf8'))) css.add(r.text);
    }
  };
  scan(baseDir, false);
  scan(headDir, true);
  return new Set([...byModule].filter(([, rules]) => rules.every((r) => css.has(r))).map(([m]) => m));
}

/**
 * Compare two builds by CSS content when the link fingerprints differ. Passes when only the chunk grouping changed:
 *  1. every rule of the base build is in the head build, unchanged (with its @media context), and the head build adds
 *     only rules of NEW CSS modules (all their module prefixes absent from the base build);
 *  2. on every page, no element carries classes of two CSS modules whose order flipped in a way that can matter for it:
 *     a rule of each module may apply to the element and both declare a conflicting property with equal importance and
 *     equal specificity (or sit in different @layer contexts), and the two rules swapped places. Anything that can't be
 *     parsed counts as a conflict (`css-order-conflict.mjs`).
 * A CSS module may also leave the page stylesheets for a file of its own, loaded with its lazy chunk (`movedToLazy`).
 * A page may lose rules of a module it does not import (Next loads CSS by import graph; a looser chunk merged it in).
 * Returns `{ ok, lines }` for the report.
 */
/**
 * 2026-12-27: the owner's 42 remarks after the general test change the look of the site itself, the demo included
 * (docs/site/remarks-2026-12-27.md). Only the style files edited for them may differ; every other rule is still compared.
 * `OWNER_2712_BASE` is a rule only the site before the remarks has: once master carries them, the exception is off by itself.
 */
const OWNER_2712 = {
  aWf7ka: 'components/country/countryHeader.module.css',
  _7iDZSG: 'components/live/actionRowPhone.module.css',
  GV1zDq: 'components/live/home.module.css',
  Py5JDa: 'components/live/nowNext.module.css',
  vKGXzG: 'components/live/roomAddConfirm.module.css',
  RVtTSq: 'components/live/streamPicker.module.css',
  _5l62ua: 'components/passport/passport.module.css',
  pewxMa: 'components/player/sceneCaption.module.css',
  JOaNuW: 'components/prelaunch/countryActions.module.css',
  fDmtjq: 'components/rating/rating.module.css',
  _afR4q: 'components/room/room.module.css',
  Z3P5OW: 'components/schedule/schedule.module.css',
  wjsZMa: 'components/shell/header.module.css',
  prvr7q: 'components/weather/weather.module.css',
};
const OWNER_2712_BASE = /^\.vKGXzG_meta\{[^}]*white-space:nowrap/;

/** The place of the sound button on the scene and the width of the postcard art: utilities the base build does not use at all. */
const OWNER_2712_UTILITIES = new Set([
  '@layer utilities .right-14{right:calc(var(--spacing) * 14)}',
  '@layer utilities .w-27{width:calc(var(--spacing) * 27)}',
  '@layer utilities @container (min-width:32rem) .\\@lg\\:right-17{right:calc(var(--spacing) * 17)}',
]);

/** The schedule link of the header got a circle (the owner's second check, 2026-12-27): only its own rules may differ. */
const HEADER_SCHEDULE = /^\.wjsZMa_schedule(?![\w-])[^,{]*(?:,\s*\.wjsZMa_schedule(?![\w-])[^,{]*)*\{/;

/**
 * The owner's changes of 2026-12-28: the passport circle of the header (and the logo that makes room for it below 375 px), a third
 * less space between the blocks of the home page. Only these rules may differ.
 */
const OWNER_2812 = [
  // 2026-12-30: the schedule button of the country panel has two lines; the name of Santiago stands left of its dot.
  /^\.[\w-]+_sched(?:Lead|Note|\[aria-pressed="?'?true"?'?\]|OnText \.[\w-]+_schedNote)\{/,
  /^\.[\w-]+_cityName\[data-side="?'?left"?'?\]\{/,
  // 2026-12-30: the blurred countdown of the phone row has an eye.
  /^\.[\w-]+_veil(?:Eye|Touch)\b/,
  // 2026-12-30: party mode shows one place per midnight, so the «Programme» tag and the dimmed cards are gone.
  /^\.[\w-]+_(?:programTag|card\[data-dim\])\{/,
  /^(?:@media [^{]*\) )?[^{]*\.wjsZMa_(?:ring|passport)(?![\w-])[^{]*\{/,
  /^@media \(max-width:374\.98px\) \.wjsZMa_logo(?: img)?\{/,
  /^@media \(min-width:768px\) \.wjsZMa_account,\s*\.wjsZMa_schedule\{order:0\}$/,
  /^@media \(max-width:767\.98px\) \.wjsZMa_header\[data-celebration\] \.wjsZMa_schedule\{display:none\}$/,
  /^(?:@media \(max-width:[\d.]+px\) )?\[data-page=S-PL-HOME\] \.GvlnBW_sec,\s*\[data-festive-sections\] \.GvlnBW_sec\{padding-top:[\d.]+rem\}$/,
  // Phone header: one gap between all icons; the stamp celebration fades the schedule and passport circles.
  /^@media (?:\(min-width:\d+px\) and )?\(max-width:767\.98px\) [^{]*\.wjsZMa_(?:bar|pass|ring|account|bell|bellOn|signIn|menu|badge|mine)(?![\w-])[^{]*\{/,
  /^(?::is\()?\[data-reduce-motion=true\] \.wjsZMa_header\[data-celebration\][^{]*\.wjsZMa_(?:mine|menu|ring)[^{]*\{transition:none\}$/,
  // After the celebration the avatar with a pass keeps its gold ring; only a soft glow is added.
  /^(?:\.wjsZMa_account\[data-glow\] \.wjsZMa_avatarPass|@keyframes wjsZMa_avatarPassGlow(?: [\d.%,a-z]+)?)\s*\{/,
  // 2026-12-29: on a phone the stamp celebration lies over the whole header and the row under it is not touched.
  /^(?:@media [^{]*\) )?[^{]*\.wjsZMa_(?:header\[data-celebration|celebration(?![\w-]))[^{]*\{/,
  /^@media \(max-width:767\.98px\) \.wjsZMa_account\[data-glow\][^{]*\{animation:none\}$/,
  // 2026-12-29: the «schedule is in the Pass» sheet is short on a phone (`scheduleGate.module.css` and its `max-md:` utilities).
  /^@media \(max-width:767\.98px\) (?:,?\s*\.[\w-]{6}_(?:preview|previewNote|row|rowExtra|perks|perkText|more|tile|perkTitle)(?:::?before|>li)?)+\{/,
  /^@layer utilities @media not all and \(min-width:48rem\) \.max-md\\:(?:max-h-44|flex-1|justify-evenly|items-center|gap-[\d\\.]+|p[bt]-[\d\\.]+)\{/,
  // «Already live» (`LiveNow.module.css`): below 1280 px the cards go to a row under the scene.
  /^@media \(m(?:in|ax)-width:12(?:80|79\.98)px\) \.Lj096q_(?:narrow|scene)\{display:none\}$/,
  /^@media \(min-width:1280px\) section:has\(>\.Lj096q_scene\) \[data-scene-place\]\{max-width:calc\(100% - 19\.5rem\)\}$/,
  // The four game cards of the home page (`HomeGames.module.css`) gave way to the playable demos (`GamesDemo.module.css`).
  /^(?:@media [^{]*\) )?\.dbZlnG_[^{]*\{/,
  // 2027-01-02: the pass block of the home page (`PassJourney.module.css`) gave way to the showcase (`PassShowcase.module.css`).
  /^(?:@media [^{]*\) )?\._3_G-wW_[^{]*\{/,
  // 2026-12-30: fields are at least 16 px on touch screens, so an iPhone does not zoom the page (`app/globals.css`).
  /^@media \(hover:none\) and \(pointer:coarse\) input:not\([^{]*\),\s*textarea,\s*select\{font-size:max\(12pt,\s*1rem\)!important\}$/,
];

export function compareCssContent(baseDir, headDir, fpA, fpB) {
  const parts = new Map();
  const a = pageRules(baseDir, fpA, new Map(), parts);
  const b = pageRules(headDir, fpB, new Map(), parts);
  const all = (x) => new Set(Object.values(x).flat());
  const ra = all(a);
  const rb = all(b);
  const basePrefixes = new Set([...ra].flatMap(modulePrefixes));
  const isNew = (r) => {
    const p = modulePrefixes(r);
    return p.length > 0 && p.every((x) => !basePrefixes.has(x));
  };
  const ownerOn = [...ra].some((r) => OWNER_2712_BASE.test(r));
  const byOwner = (r) => {
    if (ownerOn && OWNER_2712_UTILITIES.has(r)) return true;
    if (HEADER_SCHEDULE.test(r) || OWNER_2812.some((x) => x.test(r))) return true;
    const p = modulePrefixes(r);
    return ownerOn && p.length > 0 && p.every((m) => m in OWNER_2712 || !basePrefixes.has(m));
  };
  const lines = [];
  const gone = [...ra].filter((r) => !rb.has(r));
  const headPrefixes = new Set([...rb].flatMap(modulePrefixes));
  const moved = movedToLazy(gone, headPrefixes, baseDir, headDir);
  const isMoved = (r) => {
    const p = modulePrefixes(r);
    return p.length > 0 && p.every((m) => moved.has(m));
  };
  const added = [...rb].filter((r) => !ra.has(r));
  // A module renamed by the bundler (2026-12-24: `next/font` hashes its options and the file it is called from): the same rules
  // under one other prefix that the base build does not have.
  const bare = (r) => r.replace(/(\.|@keyframes\s+)_?[A-Za-z0-9_-]{6}_(?=[A-Za-z])/g, '$1*_');
  const addedBare = new Set(added.filter(isNew).map(bare));
  const isRenamed = (r) => modulePrefixes(r).length > 0 && modulePrefixes(r).every((m) => !headPrefixes.has(m)) && addedBare.has(bare(r));
  const removed = gone.filter((r) => !byOwner(r) && !isMoved(r) && !isRenamed(r) && !SAME_LOOK.test(r) && !OLD_MENU.test(r) && !OLD_TV.test(r) && !SITE_SCROLL.test(r) && !OLD_RESET.test(r) && !UNUSED_UTILITY.test(r) && !DOUBLED.test(r));
  const addedOther = added.filter((r) => !byOwner(r) && !isNew(r) && !SPEC27_ADDED.test(r) && !SAME_LOOK.test(r) && !WITHOUT_OLD_MENU.test(r) && !DOUBLED.test(r));
  for (const r of removed.slice(0, 20)) lines.push(`rule gone or changed: ${r.slice(0, 200)}`);
  for (const r of addedOther.slice(0, 20)) lines.push(`rule added outside a new CSS module: ${r.slice(0, 200)}`);
  // Order: the cascade between two CSS modules matters only for an element that carries classes of both. For each page,
  // find module pairs whose order flipped; the page fails only if its HTML has an element with classes of such a pair.
  let orderPages = 0;
  let movedPages = 0;
  for (const page of Object.keys(fpA)) {
    if (!(page in b)) continue;
    const pb = new Set(b[page]);
    const pa = new Set(a[page]);
    const firstPos = (rules, shared) => {
      const pos = new Map();
      rules.filter((r) => shared.has(r)).forEach((r, i) => modulePrefixes(r).forEach((m) => pos.has(m) || pos.set(m, i)));
      return pos;
    };
    const oa = firstPos(a[page], pb);
    const ob = firstPos(b[page], pa);
    const mods = [...oa.keys()].filter((m) => ob.has(m));
    const flipped = [];
    for (const m of mods) for (const n of mods) if (m < n && oa.get(m) < oa.get(n) !== ob.get(m) < ob.get(n)) flipped.push([m, n]);
    if (!flipped.length) continue;
    movedPages += 1;
    let html = '';
    try {
      html = readFileSync(join(headDir, page), 'utf8');
    } catch {
      // no page — nothing to clash
    }
    const elements = htmlElements(html);
    const lastPos = (rules) => {
      const pos = new Map();
      rules.forEach((r, i) => pos.set(r, i));
      return pos;
    };
    const posA = lastPos(a[page]);
    const posB = lastPos(b[page]);
    const structured = b[page].map((t) => parts.get(t)).filter(Boolean);
    const carries = (el, m) => el.classes.some((c) => c.startsWith(m + '_'));
    const clash = [];
    for (const [m, n] of flipped) {
      for (const el of elements) {
        if (!carries(el, m) || !carries(el, n)) continue;
        const reason = orderConflict(m, n, el, structured, posA, posB, modulePrefixes);
        if (reason) {
          clash.push(`(${m}/${n}): ${reason}`);
          break;
        }
      }
    }
    if (clash.length) {
      orderPages += 1;
      if (orderPages <= 10) lines.push(`order of CSS modules changed on one element: ${page} ${clash.join(', ')}`);
    }
  }
  if (moved.size) lines.push(`CSS modules moved whole to a lazy chunk's own file (no page carries them): ${[...moved].join(', ')}, ${gone.length - removed.length} rules`);
  const newPrefixes = [...new Set(added.filter(isNew).flatMap(modulePrefixes))];
  lines.push(
    `css content: ${ra.size} base rules, ${removed.length} gone/changed, ${addedOther.length} added outside new modules, ` +
      `${added.length - addedOther.length} rules of new modules (${newPrefixes.join(', ') || 'none'}), module order moved on ${movedPages} page(s), on a shared element on ${orderPages}`,
  );
  return { ok: removed.length === 0 && addedOther.length === 0 && orderPages === 0, lines };
}

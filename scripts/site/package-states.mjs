#!/usr/bin/env node
// Стан сайту (рішення власника 2026-12-22): один пакет статики з обома станами для Worker-а краю (workers/edge/src/siteState.ts).
//   node scripts/site/package-states.mjs [--prefest out-prelaunch] [--festive out] [--out out-package] [--check]
// `--check` — лише перевірки, без запису пакета.
// - файли передстарту (`prefest`) — у корені, без змін;
// - сторінки святкового стану (`festive`: HTML, 404 і дані RSC — `index.txt`, `__next.*.txt`) — під `/__fest/<той самий шлях>`;
// - решта святкових файлів — у корені; той самий шлях з іншими байтами — помилка зі списком шляхів;
// - один `robots.txt` і один `sitemap.xml` — передстартові (обидва стани мають однакові канонічні адреси);
// - `_headers` і `_redirects` зливаються; конфлікт правила для того самого шляху — помилка. Святкове `/pricing/` → `/pass/`
//   (і `/toasts` → `/pass/`) відкидається: `/pricing/` лишається сторінкою. Правила `_redirects` НЕ дублюються під `/__fest`:
//   ASSETS застосовує `_redirects` раніше за файли, тож така копія затуляла б сторінку святкового стану (2026-12-22: базові
//   сторінки багатопоясних країн і `/about/` у святковому стані віддавали передстартову переадресацію);
// - пари станів (`checkStatePairs`): сторінка передстарту без святкової пари (крім PREFEST_ONLY_PAGES), переадресація передстарту,
//   що в святковому стані веде в нікуди, чи правило, яке затуляє сторінку `/__fest/` або сторінку передстарту, — помилка;
// - canonical і hreflang кожної сторінки, що є в обох станах, мають збігатися — інакше помилка;
// - понад 100 000 файлів (ліміт Workers Paid) або файл понад 25 MiB — помилка;
// - маніфест сторінок кожного стану — `<out>.manifest.json` поруч із пакетом (не викладається);
// - посвідчення пакета `/package-id.json` (коміт, час, sha256 файлів — `package-id.mjs`): за ним `deploy:site` перевіряє,
//   що дзеркало й time2fest.com отримали ті самі байти.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSafeOutDir, listFiles } from './assemble.mjs';
import { gitState, writePackageId } from './package-id.mjs';

export const FEST_PREFIX = '/__fest';
/** Ліміти Workers Static Assets (Workers Paid): файлів на версію, розмір файлу, правила `_headers` і `_redirects`. */
export const LIMITS = { files: 100_000, fileBytes: 25 * 2 ** 20, headerRules: 100, staticRedirects: 2000, dynamicRedirects: 100 };
/** Файли, яких у пакеті рівно по одному: беремо передстартові. */
export const SINGLE_FILES = ['robots.txt', 'sitemap.xml'];
/** Святкові файли, які в пакет не йдуть (`_routes.json` — файл Pages, Workers його не читають). */
export const DROPPED_FESTIVE_FILES = ['_routes.json'];
/** Святкові переадресації, що в пакеті не діють: `/pricing/` лишається сторінкою передстарту. */
const DROPPED_FESTIVE_REDIRECT = /^(\/(?:uk|es|fr|en))?\/(?:pricing|toasts)\/?$/;
/** Сторінки, яким дозволено бути лише в передстарті (у святковому стані Worker віддає їх зі звичайної статики). */
export const PREFEST_ONLY_PAGES = /^(\/(?:uk|es|fr))?\/pricing\/$/;

const base = (rel) => rel.slice(rel.lastIndexOf('/') + 1);

/** Файл сторінки, що залежить від стану: HTML (сторінки й 404) і дані RSC. */
export function isStatePage(rel) {
  const b = base(rel);
  return b.endsWith('.html') || b === 'index.txt' || (b.startsWith('__next.') && b.endsWith('.txt'));
}

/** Адреса сторінки за файлом `…/index.html` (`/a/b/`), інакше null. */
export function pagePathOf(rel) {
  if (rel === 'index.html') return '/';
  return rel.endsWith('/index.html') ? `/${rel.slice(0, -'index.html'.length)}` : null;
}

// ---------- _headers ----------

/** `_headers` → [{ pattern, headers: [name, value][] }] (коментарі й порожні рядки відкидаються). */
export function parseHeaders(text) {
  const rules = [];
  let cur = null;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (/^\s/.test(line)) {
      if (!cur) throw new Error(`_headers: header without a path: ${line.trim()}`);
      const i = line.indexOf(':');
      if (i < 0) throw new Error(`_headers: bad line: ${line.trim()}`);
      cur.headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
    } else {
      cur = { pattern: line.trim(), headers: [] };
      rules.push(cur);
    }
  }
  return rules;
}

/** Правила одного шляху разом: name (малими) → значення (кілька значень одного імені — через «, » у порядку появи). */
function headerMap(rules) {
  const byPattern = new Map();
  for (const r of rules) {
    const m = byPattern.get(r.pattern) ?? new Map();
    for (const [name, value] of r.headers) {
      const k = name.toLowerCase();
      m.set(k, { name, value: m.has(k) ? `${m.get(k).value}, ${value}` : value });
    }
    byPattern.set(r.pattern, m);
  }
  return byPattern;
}

/** Шаблон правила (`*`, `:placeholder`) → RegExp. */
export function patternRegExp(pattern) {
  const src = pattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '(.*)')
    .replace(/:[A-Za-z]\w*/g, '([^/]+)');
  return new RegExp(`^${src}$`);
}

/**
 * Злиття `_headers`. Той самий шлях і той самий заголовок з різними значеннями, або заголовок лише в одному з двох
 * правил того самого шляху — конфлікт. Правила (крім `/*`), що збігаються з адресами сторінок святкового стану,
 * дублюються з префіксом `/__fest`.
 */
export function mergeHeaders(preText, festText, festPagePaths = []) {
  const pre = headerMap(parseHeaders(preText));
  const fest = headerMap(parseHeaders(festText));
  const conflicts = [];
  const merged = new Map(pre);
  for (const [pattern, fm] of fest) {
    const pm = pre.get(pattern);
    if (!pm) {
      merged.set(pattern, fm);
      continue;
    }
    for (const k of new Set([...pm.keys(), ...fm.keys()])) {
      const a = pm.get(k)?.value;
      const b = fm.get(k)?.value;
      if (a !== b) conflicts.push(`${pattern} ${pm.get(k)?.name ?? fm.get(k)?.name}: prefest ${a ?? '(none)'} / festive ${b ?? '(none)'}`);
    }
  }
  for (const [pattern, m] of [...merged]) {
    if (pattern === '/*' || pattern.startsWith(FEST_PREFIX)) continue;
    const re = patternRegExp(pattern);
    if (festPagePaths.some((p) => re.test(p))) merged.set(`${FEST_PREFIX}${pattern}`, m);
  }
  const lines = [];
  for (const [pattern, m] of merged) {
    lines.push(pattern);
    for (const { name, value } of m.values()) lines.push(`  ${name}: ${value}`);
    lines.push('');
  }
  return { text: lines.join('\n'), rules: merged.size, conflicts };
}

// ---------- _redirects ----------

/** `_redirects` → [{ from, to, code }]. */
export function parseRedirects(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const [from, to, code = '302'] = t.split(/\s+/);
    if (!from || !to) throw new Error(`_redirects: bad line: ${t}`);
    out.push({ from, to, code });
  }
  return out;
}

const isDynamic = (r) => r.from.includes('*') || /:[A-Za-z]/.test(r.from);

/**
 * Злиття `_redirects`: спершу точні правила (передстарт, далі нові святкові), потім динамічні — Cloudflare рахує
 * динамічними всі правила після першого з `*`. Те саме джерело з іншою ціллю чи кодом — конфлікт. Святкові `/pricing/`
 * і `/toasts` відкидаються. Копій під `/__fest` немає: правило з джерелом-сторінкою святкового стану діє лише в передстарті
 * (у святковому стані `/__fest/<шлях>` — файл, і Worker віддає його); `checkStatePairs` стежить, щоб нічого не затуляло.
 */
export function mergeRedirects(preText, festText) {
  const pre = parseRedirects(preText);
  const fest = parseRedirects(festText);
  const conflicts = [];
  const dropped = [];
  const bySource = new Map(pre.map((r) => [r.from, r]));
  const all = [...pre];
  for (const r of fest) {
    let decoded = r.from;
    try {
      decoded = decodeURI(r.from);
    } catch {
      /* як є */
    }
    if (DROPPED_FESTIVE_REDIRECT.test(decoded)) {
      dropped.push(`${r.from} ${r.to} ${r.code}`);
      continue;
    }
    const p = bySource.get(r.from);
    if (p) {
      if (p.to !== r.to || p.code !== r.code) conflicts.push(`${r.from}: prefest → ${p.to} ${p.code} / festive → ${r.to} ${r.code}`);
      continue;
    }
    bySource.set(r.from, r);
    all.push(r);
  }
  const statics = all.filter((r) => !isDynamic(r));
  const dynamics = all.filter(isDynamic);
  const rules = [...statics, ...dynamics];
  const text = [
    '# Злито scripts/site/package-states.mjs: передстарт + святковий стан. Під /__fest правил немає (вони затуляли б сторінки свята).',
    ...rules.map((r) => `${r.from} ${r.to} ${r.code}`),
    '',
  ].join('\n');
  return { text, rules, statics: statics.length, dynamics: dynamics.length, conflicts, dropped };
}

// ---------- пари станів ----------

/** Шлях сторінки-цілі переадресації без запиту й якоря; null — зовнішня адреса, ціль із підстановкою чи файл. */
function targetPath(to) {
  if (!to.startsWith('/') || to.startsWith('//') || to.includes(':') || to.includes('*')) return null;
  const path = to.replace(/[?#].*$/, '');
  return path.slice(path.lastIndexOf('/') + 1).includes('.') ? null : path;
}

/**
 * Пари станів у пакеті. Повертає список помилок.
 * - сторінка передстарту без сторінки святкового стану (крім `PREFEST_ONLY_PAGES`);
 * - переадресація передстарту, джерело якої не є сторінкою свята (тож святковий стан її успадковує), веде на адресу,
 *   якої в святковому стані немає (ні сторінки свята, ні сторінки передстарту, ні іншого правила);
 * - правило пакета, яке затуляє сторінку `/__fest/…` (ASSETS застосовує `_redirects` раніше за файли);
 * - правило святкового стану, яке затуляє сторінку передстарту.
 * @param {{ prePages: string[], festPages: string[], preRedirects: {from:string,to:string,code:string}[],
 *   festRedirects: {from:string,to:string,code:string}[], rules: {from:string,to:string,code:string}[] }} a
 */
export function checkStatePairs({ prePages, festPages, preRedirects, festRedirects, rules }) {
  const errors = [];
  const fest = new Set(festPages);
  const pre = new Set(prePages);
  const sources = new Set(rules.map((r) => r.from));
  const slash = (p) => (p.endsWith('/') ? p : `${p}/`);
  const noPair = prePages.filter((p) => !fest.has(p) && !PREFEST_ONLY_PAGES.test(p));
  if (noPair.length) errors.push(`prefest page without a festive page (${noPair.length}):\n  ${noPair.slice(0, 50).join('\n  ')}`);

  const dangling = [];
  for (const r of preRedirects) {
    if (isDynamic(r) || fest.has(slash(r.from))) continue;
    const t = targetPath(r.to);
    if (t === null) continue;
    if (fest.has(slash(t)) || pre.has(slash(t)) || sources.has(t)) continue;
    dangling.push(`${r.from} ${r.to}`);
  }
  if (dangling.length) {
    errors.push(`prefest redirect with no target in the festive state (${dangling.length}):\n  ${dangling.slice(0, 50).join('\n  ')}`);
  }

  const shadows = [];
  const festRaw = festPages.flatMap((p) => [`${FEST_PREFIX}${p}`, `${FEST_PREFIX}${p}`.replace(/\/$/, '')]);
  for (const r of rules) {
    const re = patternRegExp(r.from);
    const hit = festRaw.find((p) => re.test(p));
    if (hit || r.from.startsWith(`${FEST_PREFIX}/`)) shadows.push(`${r.from} ${r.to} ${r.code} (festive page ${hit ?? r.from})`);
  }
  for (const r of festRedirects) {
    const re = patternRegExp(r.from);
    const hit = prePages.find((p) => re.test(p) || re.test(p.replace(/\/$/, '')));
    if (hit && sources.has(r.from)) shadows.push(`${r.from} ${r.to} ${r.code} (prefest page ${hit})`);
  }
  if (shadows.length) errors.push(`_redirects rule shadows a page (${shadows.length}):\n  ${shadows.slice(0, 50).join('\n  ')}`);
  return errors;
}

// ---------- canonical / hreflang ----------

const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
  return m ? (m[1] ?? m[2]) : null;
};

/** canonical і hreflang сторінки (порядок hreflang не важить). */
export function seoLinks(html) {
  const head = html.slice(0, Math.max(html.search(/<\/head>/i), 0) || html.length);
  let canonical = null;
  const alternates = [];
  for (const tag of head.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = (attr(tag, 'rel') ?? '').toLowerCase();
    if (rel === 'canonical') canonical = attr(tag, 'href');
    else if (rel === 'alternate' && attr(tag, 'hreflang')) alternates.push(`${attr(tag, 'hreflang')} ${attr(tag, 'href')}`);
  }
  return { canonical, alternates: alternates.sort() };
}

/** Різниця canonical/hreflang однієї сторінки або null. */
export function seoDiff(path, preHtml, festHtml) {
  const a = seoLinks(preHtml);
  const b = seoLinks(festHtml);
  if (a.canonical !== b.canonical) return `${path}: canonical prefest ${a.canonical} / festive ${b.canonical}`;
  if (a.alternates.join('|') !== b.alternates.join('|')) {
    return `${path}: hreflang prefest [${a.alternates.join(', ')}] / festive [${b.alternates.join(', ')}]`;
  }
  return null;
}

// ---------- план ----------

/**
 * Чистий план пакета.
 * @param {string[]} preFiles  posix-шляхи файлів передстарту
 * @param {string[]} festFiles posix-шляхи файлів святкового стану
 * @returns {{ pre: string[], festMoved: { rel: string, to: string }[], festRoot: string[], same: string[],
 *   singles: string[], dropped: string[], manifest: { prefest: string[], festive: string[] } }}
 *   `same` — святкові файли, шлях яких уже є в передстарті (байти треба порівняти).
 */
export function planPackage(preFiles, festFiles) {
  const preSet = new Set(preFiles);
  const pre = preFiles.filter((f) => f !== '_headers' && f !== '_redirects');
  const festMoved = [];
  const festRoot = [];
  const same = [];
  const singles = [];
  const dropped = [];
  for (const rel of festFiles) {
    if (rel === '_headers' || rel === '_redirects') continue;
    if (DROPPED_FESTIVE_FILES.includes(rel)) dropped.push(rel);
    else if (SINGLE_FILES.includes(rel)) singles.push(rel);
    else if (isStatePage(rel)) festMoved.push({ rel, to: `${FEST_PREFIX.slice(1)}/${rel}` });
    else if (preSet.has(rel)) same.push(rel);
    else festRoot.push(rel);
  }
  const pages = (files) => files.map(pagePathOf).filter((p) => p !== null).sort();
  return { pre, festMoved, festRoot, same, singles, dropped, manifest: { prefest: pages(preFiles), festive: pages(festFiles) } };
}

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

function sameBytes(a, b) {
  const sa = statSync(a).size;
  if (sa !== statSync(b).size) return false;
  return sha(a) === sha(b);
}

/**
 * Збирає пакет. Помилки (зіткнення, конфлікти правил, SEO, ліміти) — у `errors`; пакет тоді не пишеться.
 * @returns {{ errors: string[], warnings: string[], stats: Record<string, number> }}
 */
export function packageStates({ prefestDir, festiveDir, outDir, manifestPath, dryRun = false }) {
  const preFiles = listFiles(prefestDir);
  const festFiles = listFiles(festiveDir);
  const plan = planPackage(preFiles, festFiles);
  const errors = [];
  const warnings = [];

  const collisions = plan.same.filter((rel) => !sameBytes(join(prefestDir, rel), join(festiveDir, rel)));
  if (collisions.length) errors.push(`same path, different bytes (${collisions.length}):\n  ${collisions.join('\n  ')}`);

  for (const rel of plan.singles) {
    const a = join(prefestDir, rel);
    if (!existsSync(a)) errors.push(`${rel}: festive has it, prefest does not (the package keeps one, from prefest)`);
    else if (!sameBytes(a, join(festiveDir, rel))) warnings.push(`${rel}: festive differs; the package keeps the prefest one`);
  }

  const festPagePaths = plan.manifest.festive;
  const read = (dir, f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : '');
  const headers = mergeHeaders(read(prefestDir, '_headers'), read(festiveDir, '_headers'), festPagePaths);
  for (const c of headers.conflicts) errors.push(`_headers conflict: ${c}`);
  if (headers.rules > LIMITS.headerRules) errors.push(`_headers: ${headers.rules} rules > ${LIMITS.headerRules}`);
  const preRedirectsText = read(prefestDir, '_redirects');
  const festRedirectsText = read(festiveDir, '_redirects');
  const redirects = mergeRedirects(preRedirectsText, festRedirectsText);
  for (const c of redirects.conflicts) errors.push(`_redirects conflict: ${c}`);
  if (redirects.statics > LIMITS.staticRedirects) errors.push(`_redirects: ${redirects.statics} static > ${LIMITS.staticRedirects}`);
  if (redirects.dynamics > LIMITS.dynamicRedirects) errors.push(`_redirects: ${redirects.dynamics} dynamic > ${LIMITS.dynamicRedirects}`);
  for (const d of redirects.dropped) warnings.push(`_redirects: festive rule dropped (/pricing/ stays a page): ${d}`);

  errors.push(
    ...checkStatePairs({
      prePages: plan.manifest.prefest,
      festPages: plan.manifest.festive,
      preRedirects: parseRedirects(preRedirectsText),
      festRedirects: parseRedirects(festRedirectsText),
      rules: redirects.rules,
    }),
  );

  const preSet = new Set(plan.manifest.prefest);
  const both = plan.manifest.festive.filter((p) => preSet.has(p));
  const seo = [];
  for (const p of both) {
    const rel = p === '/' ? 'index.html' : `${p.slice(1)}index.html`;
    const d = seoDiff(p, readFileSync(join(prefestDir, rel), 'utf8'), readFileSync(join(festiveDir, rel), 'utf8'));
    if (d) seo.push(d);
  }
  if (seo.length) errors.push(`canonical/hreflang differ between states (${seo.length}):\n  ${seo.slice(0, 50).join('\n  ')}`);

  const total = plan.pre.length + plan.festMoved.length + plan.festRoot.length + 2;
  if (total > LIMITS.files) errors.push(`${total} files > ${LIMITS.files} (Workers static assets limit)`);
  const big = [
    ...plan.pre.map((r) => join(prefestDir, r)),
    ...plan.festMoved.map((m) => join(festiveDir, m.rel)),
    ...plan.festRoot.map((r) => join(festiveDir, r)),
  ].filter((p) => statSync(p).size > LIMITS.fileBytes);
  if (big.length) errors.push(`files over 25 MiB:\n  ${big.join('\n  ')}`);

  const stats = {
    prefestFiles: plan.pre.length,
    festiveMoved: plan.festMoved.length,
    festiveRoot: plan.festRoot.length,
    shared: plan.same.length,
    total,
    prefestPages: plan.manifest.prefest.length,
    festivePages: plan.manifest.festive.length,
    bothPages: both.length,
    headerRules: headers.rules,
    staticRedirects: redirects.statics,
    dynamicRedirects: redirects.dynamics,
  };
  if (errors.length || dryRun) return { errors, warnings, stats };

  rmSync(outDir, { recursive: true, force: true });
  const made = new Set();
  const copy = (from, to) => {
    const parent = dirname(to);
    if (!made.has(parent)) {
      mkdirSync(parent, { recursive: true });
      made.add(parent);
    }
    copyFileSync(from, to);
  };
  for (const rel of plan.pre) copy(join(prefestDir, rel), join(outDir, rel));
  for (const m of plan.festMoved) copy(join(festiveDir, m.rel), join(outDir, m.to));
  for (const rel of plan.festRoot) copy(join(festiveDir, rel), join(outDir, rel));
  writeFileSync(join(outDir, '_headers'), headers.text);
  writeFileSync(join(outDir, '_redirects'), redirects.text);
  if (manifestPath) {
    writeFileSync(
      manifestPath,
      `${JSON.stringify({ prefix: FEST_PREFIX, ...plan.manifest, both: both.length, stats }, null, 2)}\n`,
    );
  }
  return { errors, warnings, stats };
}

export function parseArgs(argv) {
  const flag = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
  return {
    prefest: flag('--prefest', 'out-prelaunch'),
    festive: flag('--festive', 'out'),
    out: flag('--out', 'out-package'),
    check: argv.includes('--check'),
  };
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function main(argv) {
  const args = parseArgs(argv);
  if (!isSafeOutDir(args.out, ROOT)) {
    console.error(`[package] refusing --out ${args.out}: must be a direct child of the repo root named out-<name>`);
    return 1;
  }
  if ([args.prefest, args.festive].includes(args.out)) {
    console.error('[package] --out must differ from the inputs');
    return 1;
  }
  const prefestDir = resolve(ROOT, args.prefest);
  const festiveDir = resolve(ROOT, args.festive);
  for (const d of [prefestDir, festiveDir]) {
    if (!existsSync(d)) {
      console.error(`[package] missing input: ${d}`);
      return 1;
    }
  }
  const outDir = resolve(ROOT, args.out);
  const r = packageStates({ prefestDir, festiveDir, outDir, manifestPath: `${outDir}.manifest.json`, dryRun: args.check });
  for (const w of r.warnings) console.warn(`[package] warning: ${w}`);
  console.log(`[package] ${JSON.stringify(r.stats)}`);
  if (r.errors.length) {
    for (const e of r.errors) console.error(`[package] ERROR: ${e}`);
    return 1;
  }
  if (args.check) {
    console.log('[package] --check: no errors');
    return 0;
  }
  const id = writePackageId(outDir, gitState(ROOT));
  console.log(`[package] ${args.out}: ${r.stats.total} files (manifest ${args.out}.manifest.json)`);
  console.log(`[package] package-id: commit ${id.commit}${id.dirty ? ' (dirty)' : ''}, sha256 ${id.sha256}`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (e) {
    console.error(`[package] ${e instanceof Error ? e.message : String(e)}`);
    process.exit(2);
  }
}

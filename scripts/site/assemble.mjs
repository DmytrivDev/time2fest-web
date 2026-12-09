// SPEC-25 (D1, D3): assembly of per-locale static exports into one full-site output.
// `en` export → output root; `uk|es|fr` export → `/<locale>/`. The legacy legal routes `{en,es,fr}/<doc>/` (kept in the
// source for the demo) are pruned from every locale export. When `en` is not built, `public/` entries are copied to
// the root so raw asset paths (`/flags/…`) resolve. Each locale's `404.html` stays at its locale root. Segment data
// folders `__next…/` are flattened into the dotted file names the browser requests.
import { cpSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

export const SITE_LOCALES = ['en', 'uk', 'es', 'fr'];
/** Same ids as `SITE_LEGAL_IDS` in `lib/legal/siteLinks.ts` (checked by tests/unit/site/assemble.test.ts). */
export const LEGAL_IDS = ['terms', 'privacy', 'refunds', 'rules', 'cookies', 'credits', 'help'];
const LEGACY_LEGAL_LOCALES = ['en', 'es', 'fr'];

const toPosix = (p) => p.split(sep).join('/');

/**
 * Next writes a page's segment data as nested folders (`countries/__next.!X/__PAGE__.txt`) while the browser requests
 * one dotted file (`countries/__next.!X.__PAGE__.txt`) on client navigation and prefetch — the same flattening as
 * scripts/prelaunch/build.mjs (`flattenSegments`). Other paths are returned unchanged.
 */
export function flattenSegmentPath(rel) {
  const parts = rel.split('/');
  const i = parts.findIndex((p, k) => p.startsWith('__next') && k < parts.length - 1);
  if (i < 0) return rel;
  return [...parts.slice(0, i), parts.slice(i).join('.')].join('/');
}

/** True for a file of a legacy `/{en,es,fr}/<legal id>/…` route (relative to its export root). */
export function isPrunedLegal(rel) {
  const [first, second] = rel.split('/');
  return LEGACY_LEGAL_LOCALES.includes(first) && LEGAL_IDS.includes(second) && rel.split('/').length > 2;
}

/**
 * Pure copy plan.
 * @param {Record<string, string[]>} exports  locale → posix paths of every file in that locale's export
 * @param {{ publicFiles?: string[] }} [opts]  posix paths of `public/` files (used only when `en` is not built)
 * @returns {{ copy: { from: string, locale: string|null, rel: string, to: string }[], pruned: string[] }}
 *   `locale` null = a `public/` file; `to` is relative to the output root.
 */
export function assemblyPlan(exports, opts = {}) {
  const copy = [];
  const pruned = [];
  for (const locale of Object.keys(exports)) {
    if (!SITE_LOCALES.includes(locale)) throw new Error(`unknown locale: ${locale}`);
    const prefix = locale === 'en' ? '' : `${locale}/`;
    for (const rel of exports[locale]) {
      if (isPrunedLegal(rel)) {
        pruned.push(`${prefix}${rel}`);
        continue;
      }
      copy.push({ from: 'export', locale, rel, to: `${prefix}${flattenSegmentPath(rel)}` });
    }
  }
  if (!('en' in exports)) {
    for (const rel of opts.publicFiles ?? []) copy.push({ from: 'public', locale: null, rel, to: rel });
  }
  const seen = new Map();
  for (const c of copy) {
    if (seen.has(c.to)) throw new Error(`assembly collision at ${c.to}: ${seen.get(c.to)} and ${c.locale ?? 'public'}`);
    seen.set(c.to, c.locale ?? 'public');
  }
  return { copy, pruned };
}

export function listFiles(dir) {
  const acc = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else acc.push(toPosix(relative(dir, p)));
    }
  };
  walk(dir);
  return acc.sort();
}

/** Executes a plan: `dirs` locale → export dir; `publicDir` for `public` entries. */
export function applyPlan(plan, dirs, publicDir, outDir) {
  const made = new Set();
  for (const c of plan.copy) {
    const src = c.locale === null ? join(publicDir, c.rel) : join(dirs[c.locale], c.rel);
    const dest = join(outDir, c.to);
    const parent = dirname(dest);
    if (!made.has(parent)) {
      mkdirSync(parent, { recursive: true });
      made.add(parent);
    }
    cpSync(src, dest);
  }
}

/** `--out` is wiped with rmSync(recursive): only a direct child of the repo root named `out…` (not `out-base`) is allowed. */
export function isSafeOutDir(out, root) {
  const abs = resolve(root, out);
  const name = basename(abs);
  return relative(root, abs) === name && /^out[-\w]*$/.test(name) && name !== 'out-base';
}

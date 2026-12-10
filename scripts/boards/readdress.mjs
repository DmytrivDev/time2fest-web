#!/usr/bin/env node
// SPEC-25 (D7, W7): re-addressed copies of the board manifests for the per-locale full site.
//   node scripts/boards/readdress.mjs --in <BT>/manifests --out <dir> [--prefix /uk]
// Every `url` and step `goto` path gets the locale prefix (`/` → `/uk/`), and `/country/<catalog slug>/` becomes
// `/country/<urlSlug>/` (catalog slug → iso from data/countries.json → urlSlug from data/prelaunch/countries.json;
// unknown → slug kept, EC-1). Query and hash are kept. Seeded app data (`href` in notifications etc.) is not touched.
// Reads the input folder only; refuses an `--out` inside the board-tools folder (`BT` is never written).
// Note: BT/snapshot.mjs reads `_common.json` from its own folder, not the manifest's; the copy here is for reference.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

/** catalog slug → urlSlug, from the two data files. */
export function slugMap(countries, prelaunch) {
  const map = {};
  for (const c of countries.countries ?? []) {
    const urlSlug = prelaunch.countries?.[c.iso]?.urlSlug;
    if (urlSlug) map[c.slug] = urlSlug;
  }
  return map;
}

export function readdressPath(value, prefix, slugs) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return value;
  const cut = value.search(/[?#]/);
  let path = cut < 0 ? value : value.slice(0, cut);
  const rest = cut < 0 ? '' : value.slice(cut);
  if (prefix && (path === prefix || path.startsWith(prefix + '/'))) return value; // already re-addressed
  path = path.replace(/^\/country\/([^/]+)(\/|$)/, (m, slug, tail) => `/country/${slugs[slug] ?? slug}${tail}`);
  return `${prefix}${path}${rest}`;
}

const ADDRESS_KEYS = new Set(['url', 'goto']);

/** Deep copy of a manifest with every `url` / `goto` re-addressed (string, or an object of strings per breakpoint). */
export function readdressManifest(node, prefix, slugs, key = null) {
  if (Array.isArray(node)) return node.map((v) => readdressManifest(v, prefix, slugs, null));
  if (node && typeof node === 'object') {
    if (ADDRESS_KEYS.has(key))
      return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, readdressPath(v, prefix, slugs)]));
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, readdressManifest(v, prefix, slugs, k)]));
  }
  return ADDRESS_KEYS.has(key) ? readdressPath(node, prefix, slugs) : node;
}

function isInside(child, parent) {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function main(argv) {
  const flag = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
  const inDir = flag('--in');
  const outDir = flag('--out');
  const prefix = (flag('--prefix') ?? '/uk').replace(/\/+$/, '');
  if (!inDir || !outDir) {
    console.error('usage: readdress.mjs --in <manifests dir> --out <dir> [--prefix /uk]');
    return 2;
  }
  const inAbs = resolve(inDir);
  const outAbs = resolve(outDir);
  // `BT` = the board-tools folder holding the manifests folder.
  if (isInside(outAbs, resolve(inAbs, '..'))) {
    console.error(`refusing to write inside ${resolve(inAbs, '..')}`);
    return 2;
  }
  const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  const slugs = slugMap(
    JSON.parse(readFileSync(join(ROOT, 'data/countries.json'), 'utf8')),
    JSON.parse(readFileSync(join(ROOT, 'data/prelaunch/countries.json'), 'utf8')),
  );
  mkdirSync(outAbs, { recursive: true });
  let n = 0;
  for (const name of readdirSync(inAbs).filter((f) => f.endsWith('.json'))) {
    const json = JSON.parse(readFileSync(join(inAbs, name), 'utf8'));
    const out = name === '_common.json' ? json : readdressManifest(json, prefix, slugs);
    writeFileSync(join(outAbs, name), JSON.stringify(out, null, 1) + '\n');
    n++;
  }
  console.log(`readdress: ${n} file(s) → ${outAbs} (prefix ${prefix})`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) process.exit(main(process.argv.slice(2)));

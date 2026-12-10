#!/usr/bin/env node
// SPEC-25 W29: validate translation scratch files and merge them into messages/{uk,en,es,fr}.json.
//
//   node scripts/i18n/merge.mjs --from NOTES/i18n [--dry-run] [--messages messages]
//
// Scratch layout (nested or flat JSON, dotted keys allowed):
//   <from>/<locale>/<namespace>.json   en | es | fr (and uk only to restate unchanged values)
//   <from>/new-keys.<phase>.json       {"flat.key": {"uk": "...", "en": "...", "es": "...", "fr": "..."}}
// Rejected (nothing is written when there is any rejection):
//   key not in uk (unless a new-key with 4 values) · a changed uk value · pass.buy.consent* ·
//   prelaunch.overrides.* for en/es/fr · empty or non-string value · ICU variables/tags differ from uk.
// Output keeps uk key order, 2-space indent, final newline, and the line ending each file already has.
// A locale file with no accepted change is not rewritten.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flatten, icuMismatch, setNested } from './icu.mjs';

export const LOCALES = ['uk', 'en', 'es', 'fr'];
const TRANSLATED = ['en', 'es', 'fr'];
const isConsent = (k) => k.startsWith('pass.buy.consent');
const isOverride = (k) => k.startsWith('prelaunch.overrides.');
const ns = (k) => k.split('.')[0];

function readCatalog(dir, locale) {
  const path = join(dir, `${locale}.json`);
  const raw = readFileSync(path, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const data = JSON.parse(raw);
  const expected = JSON.stringify(data, null, 2) + '\n';
  if (raw.replace(/\r\n/g, '\n') !== expected) {
    throw new Error(`${path} does not round-trip through JSON.stringify(…, null, 2) + "\\n"; refusing to rewrite it`);
  }
  return { path, eol, data, flat: flatten(data) };
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function jsonFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => n.endsWith('.json'))
    .sort((a, b) => Number(a.startsWith('_')) - Number(b.startsWith('_')) || a.localeCompare(b)); // _fixes last
}

/** Pure part: returns {rejections, changes, counts, out}. No file writes. */
export function planMerge({ from, messagesDir }) {
  const cats = Object.fromEntries(LOCALES.map((l) => [l, readCatalog(messagesDir, l)]));
  const ukFlat = cats.uk.flat;
  const rejections = [];
  const reject = (file, key, why) => rejections.push(`${file}: ${key} — ${why}`);
  /** locale -> key -> value (accepted) */
  const accepted = { uk: {}, en: {}, es: {}, fr: {} };
  const newKeys = {}; // key -> {uk,en,es,fr}

  // new-keys.*.json
  for (const name of jsonFiles(from).filter((n) => /^new-keys\..+\.json$/.test(n))) {
    const obj = readJson(join(from, name));
    for (const [key, vals] of Object.entries(obj)) {
      if (isConsent(key)) { reject(name, key, 'consent keys are frozen'); continue; }
      if (key in ukFlat) { reject(name, key, 'already exists in uk (new-keys must be new)'); continue; }
      const missing = LOCALES.filter((l) => typeof vals?.[l] !== 'string' || vals[l].trim() === '');
      if (missing.length) { reject(name, key, `new key needs 4 non-empty values (missing ${missing.join(',')})`); continue; }
      if (isOverride(key) && TRANSLATED.length) { reject(name, key, 'prelaunch.overrides.* only in uk'); continue; }
      let ok = true;
      for (const l of TRANSLATED) {
        const p = icuMismatch(vals.uk, vals[l]);
        if (p.length) { reject(name, `${key} [${l}]`, `ICU: ${p.join('; ')}`); ok = false; }
      }
      if (!ok) continue;
      newKeys[key] = vals;
    }
  }

  // <from>/<locale>/*.json
  for (const l of LOCALES) {
    const dir = join(from, l);
    for (const name of jsonFiles(dir)) {
      const file = `${l}/${name}`;
      const flat = flatten(readJson(join(dir, name)));
      for (const [key, value] of Object.entries(flat)) {
        if (typeof value !== 'string') { reject(file, key, 'value is not a string'); continue; }
        if (isConsent(key)) { reject(file, key, 'consent keys are frozen'); continue; }
        if (l === 'uk') {
          if (!(key in ukFlat) || ukFlat[key] !== value) reject(file, key, 'uk values never change');
          continue;
        }
        if (isOverride(key)) { reject(file, key, 'prelaunch.overrides.* is not translated'); continue; }
        if (!(key in ukFlat) && !(key in newKeys)) { reject(file, key, 'key is not in uk'); continue; }
        const ukValue = ukFlat[key] ?? newKeys[key].uk;
        if (value.trim() === '' && ukValue.trim() !== '') { reject(file, key, 'empty value'); continue; }
        const p = icuMismatch(ukValue, value);
        if (p.length) { reject(file, key, `ICU: ${p.join('; ')}`); continue; }
        accepted[l][key] = value;
      }
    }
  }
  for (const [key, vals] of Object.entries(newKeys)) for (const l of LOCALES) accepted[l][key] = vals[l];

  // build outputs
  const out = {};
  const counts = {};
  for (const l of LOCALES) {
    const cat = cats[l];
    const changed = Object.entries(accepted[l]).filter(([k, v]) => cat.flat[k] !== v);
    for (const [k, v] of changed) {
      const c = ((counts[l] ??= {})[ns(k)] ??= { added: 0, updated: 0 });
      if (k in cat.flat) c.updated += 1; else c.added += 1;
      void v;
    }
    if (!changed.length) continue;
    // Walk uk order (new uk keys appended at the end of their parent), then keep locale-only orphans.
    const ukTree = structuredClone(cats.uk.data);
    for (const [key, vals] of Object.entries(newKeys)) setNested(ukTree, key, vals.uk);
    const order = Object.keys(flatten(ukTree));
    const merged = { ...cat.flat, ...accepted[l] };
    const tree = {};
    const seen = new Set();
    for (const k of order) {
      if (k in merged) { setNested(tree, k, merged[k]); seen.add(k); }
    }
    for (const k of Object.keys(merged)) if (!seen.has(k)) setNested(tree, k, merged[k]);
    const text = (JSON.stringify(tree, null, 2) + '\n').replace(/\n/g, cat.eol);
    out[l] = { path: cat.path, text };
  }
  return { rejections, counts, out, accepted: Object.fromEntries(LOCALES.map((l) => [l, Object.keys(accepted[l]).length])) };
}

export function runMerge({ from, messagesDir, dryRun = false, log = console.log }) {
  const plan = planMerge({ from, messagesDir });
  if (plan.rejections.length) {
    log(`REJECTED ${plan.rejections.length}:`);
    for (const r of plan.rejections.slice(0, 200)) log(`  ${r}`);
    if (plan.rejections.length > 200) log(`  … and ${plan.rejections.length - 200} more`);
  }
  for (const l of LOCALES) {
    const byNs = plan.counts[l] ?? {};
    const rows = Object.entries(byNs).map(([n, c]) => `${n} +${c.added}/~${c.updated}`).join(', ');
    log(`${l}: accepted ${plan.accepted[l]} values${rows ? ` — ${rows}` : ''}`);
  }
  const wrote = [];
  if (!plan.rejections.length && !dryRun) {
    for (const [l, f] of Object.entries(plan.out)) {
      writeFileSync(f.path, f.text, 'utf8');
      wrote.push(l);
    }
  }
  log(plan.rejections.length ? 'nothing written (rejections)' : dryRun ? 'dry run: nothing written' : `written: ${wrote.join(', ') || 'nothing to change'}`);
  return { ...plan, wrote };
}

function main(argv) {
  const get = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const from = get('--from');
  if (!from) {
    console.error('usage: node scripts/i18n/merge.mjs --from NOTES/i18n [--dry-run] [--messages messages]');
    return 2;
  }
  const dryRun = argv.includes('--dry-run');
  const messagesDir = resolve(get('--messages') ?? 'messages');
  if (!existsSync(from) || !statSync(from).isDirectory()) {
    console.log(`scratch dir ${from} not found: nothing to merge`);
    return 0;
  }
  const res = runMerge({ from: resolve(from), messagesDir, dryRun });
  return res.rejections.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exitCode = main(process.argv.slice(2));
}

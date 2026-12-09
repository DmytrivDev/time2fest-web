#!/usr/bin/env node
// CSS fingerprint of a static export: per HTML page, the ordered list of
// <link rel="stylesheet"> hrefs and inline <style> hashes.
//   node scripts/site/css-fingerprint.mjs <outDir> [--strip-prefix /uk] [--out file.json]
//   node scripts/site/css-fingerprint.mjs --compare a.json b.json   (exit 1 on any difference)
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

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

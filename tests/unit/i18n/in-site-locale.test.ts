import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/** SPEC-25 W18: кожен літерал `inSiteLocale({…})` у коді має 4 непорожні мови; en/es/fr без кирилиці. */
const ROOT = process.cwd();
const SKIP = new Set(['node_modules', '.next', 'out', 'server', 'tests', 'scripts', 'public', 'docs', 'packages', '.claude', '.git']);

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name) || name.startsWith('.next') || name.startsWith('out')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
}

/** Значення мови: рядок у ' " або ` (шаблон може мати ${…}). */
const VALUE = String.raw`'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|` + '`(?:[^`\\\\]|\\\\.)*`';
const LITERAL = new RegExp(String.raw`inSiteLocale\(\{((?:${VALUE}|[^}'"` + '`' + String.raw`])*)\}\)`, 'g');
const FIELD = new RegExp(String.raw`\b(uk|en|es|fr):\s*(${VALUE})`, 'g');

describe('inSiteLocale literals (SPEC-25 W18, AC-24)', () => {
  const files: string[] = [];
  walk(ROOT, files);
  const found: { file: string; fields: Record<string, string> }[] = [];
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    if (!src.includes('inSiteLocale({')) continue;
    for (const m of src.matchAll(LITERAL)) {
      const fields: Record<string, string> = {};
      for (const fm of m[1]!.matchAll(FIELD)) fields[fm[1]!] = fm[2]!.slice(1, -1);
      found.push({ file: relative(ROOT, f).split('\\').join('/'), fields });
    }
  }

  it('finds the call sites', () => {
    expect(found.length).toBeGreaterThanOrEqual(70);
  });

  it('every literal has uk, en, es, fr, all non-empty', () => {
    for (const { file, fields } of found) {
      for (const k of ['uk', 'en', 'es', 'fr']) {
        expect(fields[k]?.trim().length ?? 0, `${file}: ${JSON.stringify(fields)} missing ${k}`).toBeGreaterThan(0);
      }
    }
  });

  it('en, es, fr values have no Cyrillic', () => {
    for (const { file, fields } of found) {
      for (const k of ['en', 'es', 'fr']) {
        expect(/[\u0400-\u04FF]/.test(fields[k] ?? ''), `${file}: ${k} = ${fields[k]}`).toBe(false);
      }
    }
  });
});

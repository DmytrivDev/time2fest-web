import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveFile, resolveNotFound } from '../../scripts/lib/staticResolve.mjs';

let dir = '';
const write = (rel: string, text: string) => {
  const f = path.join(dir, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
};

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'serve-int-'));
  write('404.html', 'root');
  write('es/404.html', 'es');
  write('uk/404.html', 'uk');
  write('index.html', 'home');
  write('es/pass/index.html', 'es pass');
  write('fr/index.html', 'fr home');
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const text = (f: string | null) => (f ? fs.readFileSync(f, 'utf8') : null);

describe('serve-int 404 per locale (SPEC-25 AC-9)', () => {
  it('missing address under a locale prefix gets that locale 404', () => {
    expect(text(resolveNotFound(dir, '/es/nope/'))).toBe('es');
    expect(text(resolveNotFound(dir, '/uk/country/x/'))).toBe('uk');
    expect(text(resolveNotFound(dir, '/es'))).toBe('es');
  });

  it('locale without its own 404.html, unprefixed and unknown prefixes fall back to the root 404', () => {
    expect(text(resolveNotFound(dir, '/fr/nope/'))).toBe('root');
    expect(text(resolveNotFound(dir, '/nope/'))).toBe('root');
    expect(text(resolveNotFound(dir, '/en/nope/'))).toBe('root');
    expect(text(resolveNotFound(dir, '/espanol/'))).toBe('root');
  });

  it('no 404.html at all gives null', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'serve-int-empty-'));
    try {
      expect(resolveNotFound(empty, '/es/x/')).toBeNull();
    } finally {
      fs.rmSync(empty, { recursive: true, force: true });
    }
  });

  it('traversal never leaves the output dir', () => {
    expect(resolveFile(dir, '/../../etc/passwd')).toBeNull();
    expect(resolveFile(dir, '/%2e%2e/%2e%2e/x')).toBeNull();
    expect(resolveFile(dir, '/es/pass/')).toMatch(/index\.html$/);
    expect(text(resolveNotFound(dir, '/es/..%2f..%2f/'))).toBe('es');
  });
});

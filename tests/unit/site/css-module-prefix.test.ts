/**
 * demo-unchanged, CSS content check (SPEC-26, 2026-12-19): a CSS-module hash that starts with a digit gets a leading
 * `_` from Turbopack (`._5GJmEG_choice`). Such a module must count as a new module, not as rules added outside one.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error — plain .mjs script without types
import { compareCssContent, fingerprintDir, modulePrefixes } from '../../../scripts/site/css-fingerprint.mjs';

function build(files: Record<string, string>, pages: Record<string, string[]>): string {
  const dir = mkdtempSync(join(tmpdir(), 'cssp-'));
  mkdirSync(join(dir, '_next'), { recursive: true });
  for (const [name, css] of Object.entries(files)) writeFileSync(join(dir, '_next', name), css);
  for (const [p, css] of Object.entries(pages)) {
    mkdirSync(join(dir, p), { recursive: true });
    const links = css.map((h) => `<link rel="stylesheet" href="/_next/${h}"/>`).join('');
    writeFileSync(join(dir, p, 'index.html'), `<html><head>${links}</head><body></body></html>`);
  }
  return dir;
}

describe('css module prefixes', () => {
  it('reads prefixes with and without the leading underscore', () => {
    expect(modulePrefixes('.j2N0uG_hero{a:b}')).toEqual(['j2N0uG']);
    expect(modulePrefixes('._5GJmEG_choice .t2f-seg{a:b}')).toEqual(['_5GJmEG']);
    expect(modulePrefixes('.wb_WdG_notTablet .j2N0uG_hero_inner{a:b}')).toEqual(['wb_WdG', 'j2N0uG']);
    expect(modulePrefixes('.-\\36 p07a_pending article>*{visibility:hidden}')).toEqual(['-6p07a']);
  });

  it("a new module's @keyframes count as that module's rules", () => {
    expect(modulePrefixes('@keyframes RafjGW_gift-flash 0%,45%{box-shadow:none}')).toEqual(['RafjGW']);
    const shared = '.aaaaaa_x{color:red}';
    const base = build({ 's1.css': shared }, { home: ['s1.css'] });
    const head = build(
      { 's2.css': shared + '.RafjGW_flash{animation:RafjGW_gift-flash 1s}@keyframes RafjGW_gift-flash{0%{opacity:1}to{opacity:0}}' },
      { home: ['s2.css'] },
    );
    const res = compareCssContent(base, head, fingerprintDir(base), fingerprintDir(head)) as { ok: boolean; lines: string[] };
    expect(res.lines.join('\n')).not.toContain('outside a new CSS module');
    expect(res.ok).toBe(true);
  });

  it('a new module whose hash starts with a digit passes as a new module', () => {
    const shared = '.aaaaaa_x{color:red}';
    const base = build({ 's1.css': shared }, { home: ['s1.css'] });
    const head = build({ 's2.css': shared + '._5GJmEG_choice{display:flex}._5GJmEG_choice .t2f-seg{width:100%}' }, { home: ['s2.css'] });
    const res = compareCssContent(base, head, fingerprintDir(base), fingerprintDir(head)) as { ok: boolean; lines: string[] };
    expect(res.lines.join('\n')).toContain('2 rules of new modules (_5GJmEG)');
    expect(res.ok).toBe(true);
  });
});

/**
 * demo-unchanged, CSS content (2026-12-18): when Turbopack regroups page CSS into other chunks, link names change on
 * every page while the styles stay the same. compareCssContent passes only a regrouping plus whole new CSS modules.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error — plain .mjs script without types
import { compareCssContent, cssRules, fingerprintDir } from '../../../scripts/site/css-fingerprint.mjs';

type Build = { pages: Record<string, { css: string[]; html?: string }>; files: Record<string, string> };
function build(b: Build): string {
  const dir = mkdtempSync(join(tmpdir(), 'cssc-'));
  for (const [name, css] of Object.entries(b.files)) {
    mkdirSync(join(dir, '_next'), { recursive: true });
    writeFileSync(join(dir, '_next', name), css);
  }
  for (const [p, { css, html = '' }] of Object.entries(b.pages)) {
    mkdirSync(join(dir, p), { recursive: true });
    const links = css.map((h) => `<link rel="stylesheet" href="/_next/${h}"/>`).join('');
    writeFileSync(join(dir, p, 'index.html'), `<html><head>${links}</head><body>${html}</body></html>`);
  }
  return dir;
}
const check = (a: string, b: string) => compareCssContent(a, b, fingerprintDir(a), fingerprintDir(b)) as { ok: boolean; lines: string[] };

const SHARED = '.aaaaaa_x{color:red}@media (max-width:10px){.aaaaaa_x{color:blue}}';
// HOME and SHARED both set color at equal specificity: an element with both classes depends on their order.
const HOME = '.bbbbbb_hero{padding:1px;color:green}';
const base = () =>
  build({
    files: { 's1.css': SHARED + HOME, 'g.css': '.flex{display:flex}' },
    pages: { about: { css: ['g.css', 's1.css'] }, home: { css: ['g.css', 's1.css'], html: '<div class="bbbbbb_hero"></div>' } },
  });

describe('css content check', () => {
  it('keeps the @media context of a rule', () => {
    expect(cssRules(SHARED)).toEqual(['.aaaaaa_x{color:red}', '@media (max-width:10px) .aaaaaa_x{color:blue}']);
  });

  it('passes a regrouping that adds a whole new CSS module', () => {
    const head = build({
      files: { 's2.css': SHARED + '.cccccc_share{gap:8px}', 'h.css': HOME, 'g.css': '.flex{display:flex}' },
      pages: { about: { css: ['g.css', 's2.css'] }, home: { css: ['g.css', 's2.css', 'h.css'], html: '<div class="bbbbbb_hero"></div>' } },
    });
    const res = check(base(), head);
    expect(res.lines.join('\n')).toContain('1 rules of new modules (cccccc)');
    expect(res.ok).toBe(true);
  });

  it('a CSS module may leave the pages only whole, for a file of its own (2026-12-24)', () => {
    const LAZY = '.dddddd_row{margin:0}.dddddd_on{color:red}';
    const make = (css: string, own = '', more = '') =>
      build({
        files: { 's1.css': SHARED + HOME + css, 'g.css': '.flex{display:flex}', 'own.css': own },
        pages: { home: { css: ['g.css', 's1.css'], html: '<div class="bbbbbb_hero"></div>' + more } },
      });
    const res = check(make(LAZY), make('', LAZY));
    expect(res.lines.join('\n')).toContain("moved whole to a lazy chunk's own file (no page carries them): dddddd, 2 rules");
    expect(res.ok).toBe(true);
    // the rules are nowhere in the new build, or not all of them, or changed
    expect(check(make(LAZY), make('')).ok).toBe(false);
    expect(check(make(LAZY), make('', '.dddddd_row{margin:0}')).ok).toBe(false);
    expect(check(make(LAZY), make('', LAZY.replace('red', 'blue'))).ok).toBe(false);
    // a page carries the class, so it needs the rule at once
    expect(check(make(LAZY), make('', LAZY, '<p class="dddddd_on"></p>')).ok).toBe(false);
  });

  it('fails when an existing rule changes, or a utility is added outside a new module', () => {
    const changed = build({
      files: { 's1.css': SHARED.replace('red', 'green') + HOME, 'g.css': '.flex{display:flex}' },
      pages: { about: { css: ['g.css', 's1.css'] }, home: { css: ['g.css', 's1.css'] } },
    });
    expect(check(base(), changed).ok).toBe(false);
    const utility = build({
      files: { 's1.css': SHARED + HOME, 'g2.css': '.flex{display:flex}.\\!block{display:block!important}' },
      pages: { about: { css: ['g2.css', 's1.css'] }, home: { css: ['g2.css', 's1.css'] } },
    });
    expect(check(base(), utility).ok).toBe(false);
  });

  it('fails when two modules swap order on a page with an element that uses both', () => {
    const swap = (html: string) =>
      build({
        files: { 'a.css': SHARED, 'b.css': HOME, 'g.css': '.flex{display:flex}' },
        pages: { about: { css: ['g.css', 'b.css', 'a.css'] }, home: { css: ['g.css', 'b.css', 'a.css'], html } },
      });
    expect(check(base(), swap('<div class="bbbbbb_hero"></div>')).ok).toBe(true);
    expect(check(base(), swap('<div class="aaaaaa_x bbbbbb_hero"></div>')).ok).toBe(false);
  });
});

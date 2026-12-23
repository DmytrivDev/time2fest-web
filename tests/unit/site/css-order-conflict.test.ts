/**
 * demo-unchanged, CSS module order (2026-12-23): a flipped pair of CSS modules on one element fails only when the
 * outcome can depend on their order — a rule of each module may apply to the element and both declare a conflicting
 * property with equal importance and equal specificity. Anything unreadable fails. Real case: /before/,
 * `<p class="GvlnBW_intro tq8Hfa_introTop">` (prefest.module.css vs PassBlock.module.css).
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error — plain .mjs script without types
import { compareCssContent, fingerprintDir } from '../../../scripts/site/css-fingerprint.mjs';
// @ts-expect-error — plain .mjs script without types
import { parseSelector, propertiesConflict } from '../../../scripts/site/css-order-conflict.mjs';

function build(files: Record<string, string>, order: string[], html: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'csso-'));
  mkdirSync(join(dir, '_next'), { recursive: true });
  for (const [name, css] of Object.entries(files)) writeFileSync(join(dir, '_next', name), css);
  mkdirSync(join(dir, 'before'), { recursive: true });
  const links = order.map((h) => `<link rel="stylesheet" href="/_next/${h}"/>`).join('');
  writeFileSync(join(dir, 'before', 'index.html'), `<html><head>${links}</head><body>${html}</body></html>`);
  return dir;
}

/** Base has a.css then b.css, head the other way round; the element carries a class of each module. */
function flip(a: string, b: string, html = '<p class="aaaaaa_intro bbbbbb_introTop">x</p>') {
  const files = { 'a.css': a, 'b.css': b };
  const base = build(files, ['a.css', 'b.css'], html);
  const head = build(files, ['b.css', 'a.css'], html);
  return compareCssContent(base, head, fingerprintDir(base), fingerprintDir(head)) as { ok: boolean; lines: string[] };
}

describe('css module order on one element', () => {
  it('passes the real case: equal !important, different specificity', () => {
    const res = flip(
      '.aaaaaa_intro{font-size:17px;color:var(--c);margin-top:12px !important;max-width:640px}@media (max-width:767.98px){.aaaaaa_intro{font-size:15px}}',
      '.bbbbbb_pass{margin-top:36px}.bbbbbb_pass .bbbbbb_introTop{margin-top:10px !important}',
    );
    expect(res.lines.join('\n')).toContain('module order moved on 1 page(s), on a shared element on 0');
    expect(res.ok).toBe(true);
  });

  it('fails on equal specificity and the same property, and names it', () => {
    const res = flip('.aaaaaa_intro{margin-top:12px}', '.bbbbbb_introTop{margin-top:10px}');
    expect(res.ok).toBe(false);
    expect(res.lines.join('\n')).toContain(
      'order of CSS modules changed on one element: /before/index.html (aaaaaa/bbbbbb): margin-top .aaaaaa_intro vs .bbbbbb_introTop',
    );
  });

  it('fails on a shorthand against its longhand', () => {
    const res = flip('.aaaaaa_intro{margin:0}', '.bbbbbb_introTop{margin-top:10px}');
    expect(res.ok).toBe(false);
    expect(res.lines.join('\n')).toContain('margin/margin-top');
  });

  it('passes when only one side is !important', () => {
    expect(flip('.aaaaaa_intro{margin-top:12px !important}', '.bbbbbb_introTop{margin-top:10px}').ok).toBe(true);
  });

  it('fails when one rule is inside @media and the other is not', () => {
    expect(flip('@media (max-width:600px){.aaaaaa_intro{color:red}}', '.bbbbbb_introTop{color:blue}').ok).toBe(false);
  });

  it('fails on a selector it cannot read', () => {
    const res = flip('.aaaaaa_intro{color:red}', '.bbbbbb_introTop:host(.x){color:blue}');
    expect(res.ok).toBe(false);
    expect(res.lines.join('\n')).toContain('unreadable selector');
  });

  it('fails on an unreadable at-rule or declaration', () => {
    expect(flip('.aaaaaa_intro{color:red}', '@scope (.x){.bbbbbb_introTop{color:blue}}').ok).toBe(false);
    expect(flip('.aaaaaa_intro{color:red}', '.bbbbbb_introTop{color blue}').ok).toBe(false);
  });

  it('passes when no property overlaps', () => {
    expect(flip('.aaaaaa_intro{color:red;font-size:17px}', '.bbbbbb_introTop{margin-top:10px;padding:0}').ok).toBe(true);
  });

  it('passes when a selector cannot apply to the element (other class, other tag, pseudo-element)', () => {
    expect(flip('.aaaaaa_intro{color:red}', '.bbbbbb_other{color:blue}').ok).toBe(true);
    expect(flip('.aaaaaa_intro{color:red}', '.bbbbbb_introTop h2{color:blue}').ok).toBe(true);
    expect(flip('.aaaaaa_intro{color:red}', '.bbbbbb_introTop::before{color:blue}').ok).toBe(true);
    // a descendant rule with a matching tag may apply
    expect(flip('.aaaaaa_intro{color:red}', '.bbbbbb_wrap p{color:blue}', '<p class="aaaaaa_intro bbbbbb_introTop">x</p>').ok).toBe(true);
    expect(flip('.aaaaaa_intro{color:red}', '.bbbbbb_wrap *{color:blue}').ok).toBe(false);
  });

  it('fails on rules in different @layer contexts', () => {
    expect(flip('@layer x{.aaaaaa_intro{color:red}}', '.bbbbbb_introTop.bbbbbb_more{color:blue}').ok).toBe(false);
  });

  it('computes specificity for :is/:not/:where and lists', () => {
    expect(parseSelector('.a:not(#b, .c)').spec).toEqual([1, 1, 0]);
    expect(parseSelector('.a:where(#b)').spec).toEqual([0, 1, 0]);
    expect(parseSelector('div > .a:hover::before').spec).toEqual([0, 2, 2]);
    expect(parseSelector('.a:has(> img)').spec).toEqual([0, 1, 1]);
    expect(parseSelector('a[href^="x y"]').spec).toEqual([0, 1, 1]);
    // Not a Tailwind utility name: Tailwind scans the repo, and a real one here would add a rule to the demo CSS.
    expect(parseSelector('.\\!t2fzq').subject.classes).toEqual(['!t2fzq']);
    expect(parseSelector('.a &')).toBeNull();
    expect(parseSelector('svg|a')).toBeNull();
  });

  it('knows shorthands, logical properties and custom properties', () => {
    expect(propertiesConflict('margin', 'margin-top')).toBe(true);
    expect(propertiesConflict('margin-top', 'margin-left')).toBe(false);
    expect(propertiesConflict('margin-inline-start', 'margin-left')).toBe(true);
    expect(propertiesConflict('inset', 'top')).toBe(true);
    expect(propertiesConflict('border-width', 'border-top-width')).toBe(true);
    expect(propertiesConflict('border-width', 'border-top-color')).toBe(false);
    expect(propertiesConflict('border-radius', 'border-top-left-radius')).toBe(true);
    expect(propertiesConflict('font', 'line-height')).toBe(true);
    expect(propertiesConflict('gap', 'row-gap')).toBe(true);
    expect(propertiesConflict('place-items', 'align-items')).toBe(true);
    expect(propertiesConflict('flex', 'flex-basis')).toBe(true);
    expect(propertiesConflict('grid-area', 'grid-row-start')).toBe(true);
    expect(propertiesConflict('-webkit-mask', 'mask-image')).toBe(true);
    expect(propertiesConflict('all', 'color')).toBe(true);
    expect(propertiesConflict('--x', '--x')).toBe(true);
    expect(propertiesConflict('--x', '--x-y')).toBe(false);
    expect(propertiesConflict('color', 'background-color')).toBe(false);
  });

  it('the real source files: the /before/ pair passes', () => {
    const root = join(__dirname, '../../..');
    // Rename the module classes the way Turbopack does, keeping selectors and declarations as written.
    const prefix = (css: string, p: string) => css.replace(/\.([A-Za-z][A-Za-z0-9_-]*)/g, (m, c) => (/^\d/.test(c) ? m : `.${p}_${c}`));
    const a = prefix(readFileSync(join(root, 'components/prefest/prefest.module.css'), 'utf8'), 'GvlnBW');
    const b = prefix(readFileSync(join(root, 'components/prefest/PassBlock.module.css'), 'utf8'), 'tq8Hfa');
    const res = flip(a, b, '<p class="GvlnBW_intro tq8Hfa_introTop">x</p>');
    expect(res.lines.join('\n')).not.toContain('order of CSS modules changed');
    expect(res.ok).toBe(true);
  });
});

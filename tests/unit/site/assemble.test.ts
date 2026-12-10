import { describe, expect, it } from 'vitest';
import { SITE_LEGAL_IDS } from '@/lib/legal/siteLinks';
import { LEGAL_IDS, assemblyPlan, flattenSegmentPath, isPrunedLegal } from '../../../scripts/site/assemble.mjs';

const exportOf = () => [
  '404.html',
  'index.html',
  'countries/index.html',
  '_next/static/chunks/a.css',
  'en/terms/index.html',
  'en/terms/index.txt',
  'es/help/index.html',
  'fr/cookies/index.html',
  'flags/ua.svg',
];

describe('SPEC-25 assembly plan (D1, D3)', () => {
  it('the prune list is the 7 legal ids of lib/legal/siteLinks.ts', () => {
    expect([...LEGAL_IDS].sort()).toEqual([...SITE_LEGAL_IDS].sort());
  });

  it('only {en,es,fr}/<legal id>/… files are pruned', () => {
    expect(isPrunedLegal('en/terms/index.html')).toBe(true);
    expect(isPrunedLegal('fr/help/index.txt')).toBe(true);
    expect(isPrunedLegal('uk/terms/index.html')).toBe(false);
    expect(isPrunedLegal('en/about/index.html')).toBe(false);
    expect(isPrunedLegal('terms/index.html')).toBe(false);
    expect(isPrunedLegal('en/terms')).toBe(false);
  });

  it('en goes to the root, uk/es/fr under /<l>/; legacy legal pages pruned everywhere; 404 at each locale root', () => {
    const { copy, pruned } = assemblyPlan({ en: exportOf(), uk: exportOf(), es: exportOf() }, { publicFiles: ['flags/ua.svg'] });
    const to = copy.map((c) => c.to);
    expect(to).toContain('index.html');
    expect(to).toContain('404.html');
    expect(to).toContain('uk/index.html');
    expect(to).toContain('uk/404.html');
    expect(to).toContain('es/_next/static/chunks/a.css');
    expect(to.filter((t) => /(^|\/)(en|es|fr)\/(terms|help|cookies)\//.test(t))).toEqual([]);
    expect(pruned).toHaveLength(4 * 3);
    expect(pruned).toContain('uk/en/terms/index.html');
    // en is built → public files are not added again (the en export already carries them).
    expect(copy.filter((c) => c.from === 'public')).toEqual([]);
  });

  it('without en, public/ files are copied to the root', () => {
    const { copy } = assemblyPlan({ uk: exportOf() }, { publicFiles: ['flags/ua.svg', '_headers'] });
    expect(copy.filter((c) => c.from === 'public').map((c) => c.to)).toEqual(['flags/ua.svg', '_headers']);
    expect(copy.some((c) => c.to === 'index.html')).toBe(false);
    expect(copy.some((c) => c.to === 'uk/index.html')).toBe(true);
  });

  it('segment data folders are flattened into the dotted names the browser requests', () => {
    expect(flattenSegmentPath('countries/__next.!KGxpdmUp/__PAGE__.txt')).toBe('countries/__next.!KGxpdmUp.__PAGE__.txt');
    expect(flattenSegmentPath('__next.!KGxpdmUp/country/$d$slug/__PAGE__.txt')).toBe('__next.!KGxpdmUp.country.$d$slug.__PAGE__.txt');
    expect(flattenSegmentPath('countries/__next._tree.txt')).toBe('countries/__next._tree.txt');
    expect(flattenSegmentPath('_next/static/chunks/a.css')).toBe('_next/static/chunks/a.css');
    const { copy } = assemblyPlan({ uk: ['countries/__next.!X/__PAGE__.txt'] });
    expect(copy[0]!.to).toBe('uk/countries/__next.!X.__PAGE__.txt');
  });

  it('refuses unknown locales and collisions', () => {
    expect(() => assemblyPlan({ de: [] })).toThrow(/unknown locale/);
    expect(() => assemblyPlan({ en: ['uk/index.html'], uk: ['index.html'] })).toThrow(/collision/);
  });
});

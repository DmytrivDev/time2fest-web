/**
 * Рішення власника 2026-12-24: «одна сторінка, один файл, де if else різні». Сторож проти другої копії: на кожну адресу -
 * рівно один файл сторінки, той самий для статусу «до свята» і для свята, і жодного другого дерева сторінок.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const files = (readdirSync('app', { recursive: true }) as string[]).map((f) => f.replaceAll('\\', '/'));
const pages = files.filter((f) => /(^|\/)page(\.\w+)?\.tsx$/.test(f));
/** Адреса без груп макета: `(live)/pass/page.tsx` → `/pass`. */
const route = (f: string) => '/' + f.split('/').slice(0, -1).filter((p) => !/^\(.*\)$/.test(p)).join('/');

describe('одна сторінка - один файл', () => {
  it('на кожну адресу рівно один файл', () => {
    const seen = new Map<string, string[]>();
    for (const p of pages) seen.set(route(p), [...(seen.get(route(p)) ?? []), p]);
    expect([...seen].filter(([, f]) => f.length > 1)).toEqual([]);
  });

  it('другого дерева за мовою чи статусом немає', () => {
    expect(files.filter((f) => /\[locale\]|\.pl\.tsx$|\.(prefest|prelaunch|full)\.tsx$/.test(f))).toEqual([]);
  });

  it('лише на свято є тільки скелетони, помилка й сторінки демо; решта - в обох статусах', () => {
    const own = pages.filter((p) => p.endsWith('.festive.tsx')).map(route).sort();
    expect(own).toEqual(['/about', '/before', '/en/[doc]', '/es/[doc]', '/fr/[doc]']);
  });

  it('кореневий макет один', () => {
    expect(files.filter((f) => /^([^/]+\/)?layout(\.\w+)?\.tsx$/.test(f)).sort()).toEqual(['(live)/layout.tsx', 'layout.tsx', 'tv/layout.tsx']);
  });

  it('різний вміст до свята й на свято - лише там, де відлік і пояснення проти ефіру; решта сторінок має один вміст', () => {
    const two = pages.filter((p) => /const (Live|Festive) = process\.env\.NEXT_PUBLIC_PRELAUNCH/.test(readFileSync(`app/${p}`, 'utf8')));
    // Нову адресу сюди - лише за рішенням власника.
    expect(two.map(route).sort()).toEqual(['/', '/country/[slug]', '/country/[slug]/[page]', '/room', '/tv']);
  });

  it('других шапки, меню, сторінок паса, документів і «Країн» немає', () => {
    for (const f of ['SiteMenu', 'PassPage', 'LegalPage', 'CountriesPage']) expect(existsSync(`components/prelaunch/${f}.tsx`), f).toBe(false);
    expect(readFileSync('components/prelaunch/SiteHeader.tsx', 'utf8')).toContain("from '@/components/shell/Header'");
  });
});

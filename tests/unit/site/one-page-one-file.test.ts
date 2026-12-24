/**
 * Рішення власника 2026-12-24: «одна сторінка, один файл, де if else різні». Сторож проти другої копії: на кожну адресу -
 * рівно один файл сторінки, той самий для статусу «до свята» і для свята, і жодного другого дерева сторінок.
 */
import { readdirSync } from 'node:fs';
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
});

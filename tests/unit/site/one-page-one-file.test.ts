/**
 * Рішення власника 2026-12-24: «одна сторінка, один файл, де if else різні». Сторож проти другої копії: на кожну адресу -
 * рівно один файл сторінки, той самий для статусу «до свята» і для свята, і жодного другого дерева сторінок.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { posix } from 'node:path';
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

  // 2026-12-24: `require` модуля з верхньорівневим `await` у залежностях (годинник сайту, `lib/time/machineLoader.ts`)
  // повертає Promise, і `.Блок` мовчки стає `undefined`: зі святкових документів зникла шапка, з паса - форма.
  // Серверна сторінка бере клієнтський блок посиланням, тож їй можна; клієнтському файлу - статичний import або `dynamic`.
  it('клієнтський файл не бере через `require` блок, що залежить від годинника сайту', () => {
    const file = (from: string, spec: string) => {
      const p = spec.startsWith('@/') ? spec.slice(2) : spec.startsWith('.') ? posix.join(posix.dirname(from), spec) : null;
      return p && ['', '.tsx', '.ts', '/index.ts', '/index.tsx'].map((e) => p + e).find((f) => existsSync(f) && statSync(f).isFile());
    };
    const code = new Map<string, string>();
    const read = (f: string) => code.get(f) ?? (code.set(f, readFileSync(f, 'utf8')), code.get(f)!);
    const deps = new Map<string, string[]>();
    const depsOf = (f: string) => {
      if (!deps.has(f)) {
        const src = read(f).replace(/(?:import|export) type [^;]+;/g, '');
        deps.set(f, [...src.matchAll(/(?:from|^import)\s*'([^']+)'/gm)].map((m) => file(f, m[1]!)).filter((d): d is string => !!d && /\.tsx?$/.test(d)));
      }
      return deps.get(f)!;
    };
    const isAsync = (start: string) => {
      const seen = new Set([start]);
      for (const f of seen) {
        if (f === 'lib/time/machineLoader.ts') return true;
        for (const d of depsOf(f)) seen.add(d);
      }
      return false;
    };
    const bad: string[] = [];
    for (const dir of ['app', 'components', 'lib'])
      for (const n of readdirSync(dir, { recursive: true }) as string[]) {
        const f = `${dir}/${n.replaceAll('\\', '/')}`;
        if (!/\.tsx?$/.test(f) || !/^'use client'/m.test(read(f))) continue;
        // До свята годинник сайту підмінено простим (`next.config.ts`), тож гілка `=== '1' ? require` безпечна.
        for (const m of read(f).matchAll(/(=== '1' \? )?\(require\('([^']+)'\)/g)) {
          const target = m[1] ? undefined : file(f, m[2]!);
          if (target && isAsync(target)) bad.push(`${f} -> ${target}`);
        }
      }
    expect(bad).toEqual([]);
  });
});

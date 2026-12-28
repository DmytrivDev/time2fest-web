import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.(tsx?|mjs|css)$/.test(e.name) ? [join(dir, e.name).replaceAll('\\', '/')] : []));

/** Ігри не важать нічого для решти сайту: їхній код, стилі й тексти бере лише `app/games/**`. */
describe('ігри - окремо від сайту', () => {
  it('ніхто поза іграми не імпортує код, тексти чи дані ігор', () => {
    // Блок «Ігри» на головній (власник 28.12.2026) малюється на сервері: людині йде лише готова розмітка.
    const HOME = 'components/home/HomeGames.tsx';
    expect(readFileSync(HOME, 'utf8')).not.toMatch(/['"]use client['"]/);
    const outside = ['app', 'components', 'lib', 'stores'].flatMap(files).filter((f) => !/^(app|components|lib)\/games\//.test(f));
    expect(outside.length).toBeGreaterThan(200);
    expect(outside.filter((f) => /['"][^'"]*(components|lib|content)\/games\//.test(readFileSync(f, 'utf8')))).toEqual([HOME]);
  });
  it('спільний каталог має від ігор одне слово - пункт меню', () => {
    const en = JSON.parse(readFileSync('messages/en.json', 'utf8')) as Record<string, unknown>;
    expect(en).not.toHaveProperty('games');
    expect((en.menu as Record<string, string>).games).toBe('Games');
  });
});

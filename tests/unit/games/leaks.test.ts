import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- скрипт збірки без типів
import { gamesLeaks } from '@/scripts/games/isolation.mjs';

const run = (site: Record<string, string>) => gamesLeaks(Object.keys(site), (f: string) => site[f]!);
const GAME = '<link href="/uk/_next/static/chunks/g.css"><script src="/uk/_next/static/chunks/g.js">';
const base = { 'uk/_next/static/chunks/g.css': '.a{--t2f-games:1}', 'uk/_next/static/chunks/g.js': '"t2f:games:best"', 'uk/_next/static/chunks/site.css': '.b{}', 'uk/games/scene/index.html': GAME };

describe('перевірка збірки: ігри лише на своїх сторінках', () => {
  it('чиста збірка', () => expect(run({ ...base, 'uk/index.html': '<link href="/uk/_next/static/chunks/site.css">' })).toEqual([]));
  it('стилі ігор на головній - помилка', () => expect(run({ ...base, 'uk/index.html': '<link href="/uk/_next/static/chunks/g.css">' })).toHaveLength(1));
  it('скрипт ігор у даних сторінки країни - помилка', () => expect(run({ ...base, 'country/japan/index.html': '["/_next/static/chunks/x.js","/uk/_next/static/chunks/g.js"]' })).toHaveLength(1));
  it('міток немає - помилка', () => expect(run({ 'games/index.html': '<link href="/_next/static/a.css">', '_next/static/a.css': '.a{}' })).toHaveLength(1));
  it('мітка стоїть у стилях ігор', () => expect(readFileSync('components/games/games.module.css', 'utf8')).toContain('--t2f-games: 1'));
});

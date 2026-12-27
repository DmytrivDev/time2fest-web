import { readFileSync } from 'node:fs';
import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { LOCALES } from '@/i18n/locales';

type Tree = { [k: string]: string | Tree };
const load = (l: string): Tree => JSON.parse(readFileSync(`content/games/texts/${l}.json`, 'utf8')) as Tree;
const flat = (t: Tree, p = ''): [string, string][] => Object.entries(t).flatMap(([k, v]) => (typeof v === 'string' ? [[p + k, v] as [string, string]] : flat(v, `${p}${k}.`)));
const args = (s: string) => [...s.matchAll(/\{(\w+)/g)].map((m) => m[1]!).filter((a, i, all) => all.indexOf(a) === i && !/^\d/.test(a)).sort();
const en = flat(load('en'));

describe('тексти ігор', () => {
  it.each(LOCALES)('%s: ті самі ключі й змінні, що в англійській; без довгих тире', (locale) => {
    const own = new Map(flat(load(locale)));
    expect([...own.keys()].sort()).toEqual(en.map(([k]) => k).sort());
    const vars = new Set(['points', 'max', 'n', 'total', 'count', 'level', 'place', 'percent', 'continent', 'utc', 'right', 'time', 'temp', 'kind']);
    for (const [k, v] of en) {
      const mine = own.get(k)!;
      expect(args(mine).filter((a) => vars.has(a)), k).toEqual(args(v).filter((a) => vars.has(a)));
      expect(mine, k).not.toMatch(/[—–]/);
      if (locale !== 'uk') expect(mine, k).not.toMatch(/[а-яіїєґ]/i);
    }
  });
  it.each(LOCALES)('%s: числа відмінюються', (locale) => {
    const t = createTranslator({ locale, messages: { g: load(locale) } }) as unknown as (k: string, v?: Record<string, unknown>) => string;
    for (const n of [0, 1, 2, 5, 21, 100, 2400]) {
      for (const k of ['g.common.points', 'g.common.perLevel', 'g.scene.found', 'g.order.sizeSummary']) expect(t(k, { points: n, count: n })).toMatch(/\d/);
    }
    if (locale === 'uk') expect([1, 2, 5, 21].map((n) => t('g.common.points', { points: n }))).toEqual(['1 бал', '2 бали', '5 балів', '21 бал']);
  });
});

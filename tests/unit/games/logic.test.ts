import { beforeEach, describe, expect, it } from 'vitest';
import { gameUnits } from '@/lib/games/units';
import { move, movedIndex, orderPoints, orderRounds } from '@/lib/games/order';
import { narrowed, sceneRounds, typingPoints } from '@/lib/games/scene';
import { bestKey, readBest, readSettings, saveBest, settingsFromSearch, settingsQuery, verdict, writeSettings } from '@/lib/games/store';
import { balanced, shownTemp, skyOf, temperaturePoints, temperatureRounds, weatherOf, withHints, withWeather, type WeatherQuestion } from '@/lib/games/weather';
import type { WeatherFile, WeatherKind } from '@/lib/weather/kinds';

/** Відтворюваний випадок. */
function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}
const units = gameUnits('en');
const NOW = Date.UTC(2026, 11, 28, 12);
const at = NOW / 1000 - 600;
const file = (kind: (i: number) => WeatherKind): WeatherFile => ({ v: 1, places: Object.fromEntries(units.map((u, i) => [u.weather, [i % 30, kind(i), at]])) });

describe('«Вгадай сцену»', () => {
  it('8 питань на рівень без повторів, 4 різні варіанти того ж рівня з відповіддю', () => {
    for (let s = 1; s < 20; s++) {
      const r = sceneRounds(units, { level: 'all', count: 8, mode: 'options' }, seeded(s));
      expect(r.map((x) => x.level)).toEqual(['easy', 'medium', 'hard']);
      for (const { level, questions } of r) {
        expect(new Set(questions.map((q) => q.answer.key)).size).toBe(8);
        for (const q of questions) {
          expect(new Set(q.options.map((o) => o.key)).size).toBe(4);
          expect(q.options).toContain(q.answer);
          expect(q.options.every((o) => o.level === level)).toBe(true);
        }
      }
    }
  });
  it('місце відповіді серед варіантів випадкове', () => {
    const r = sceneRounds(units, { level: 'medium', count: 'all', mode: 'options' }, seeded(3))[0]!;
    expect(new Set(r.questions.map((q) => q.options.indexOf(q.answer))).size).toBe(4);
  });
  it('підказки звужують список: континент, далі пояс; відповідь лишається', () => {
    const jp = units.find((u) => u.key === 'JP')!;
    expect(narrowed(units, jp, [], 0)).toHaveLength(units.length);
    const asia = narrowed(units, jp, ['CN'], 1);
    expect(asia.every((u) => u.continent === 'AS' && u.key !== 'CN')).toBe(true);
    const zone = narrowed(units, jp, ['CN', 'IN'], 2);
    expect(zone.every((u) => u.offset === 540)).toBe(true);
    expect(zone.length).toBeLessThan(asia.length);
    expect(zone).toContain(jp);
    expect([0, 1, 2, 3].map(typingPoints)).toEqual([100, 60, 30, 0]);
  });
});

describe('«Розстав за Новим роком»', () => {
  it('у питанні ніколи немає двох одиниць з однаковою північчю, і старт не правильний', () => {
    for (const size of [2, 4, 8] as const)
      for (let s = 1; s < 30; s++)
        for (const { questions } of orderRounds(units, { level: 'all', count: 16, size }, seeded(s))) {
          expect(questions).toHaveLength(16);
          for (const q of questions) {
            const m = q.right.map((u) => u.midnight);
            expect(q.right).toHaveLength(size);
            expect(new Set(m).size).toBe(size);
            expect(m).toEqual([...m].sort((a, b) => a - b));
            if (size > 2) expect(q.start.map((u) => u.key)).not.toEqual(q.right.map((u) => u.key));
            expect([...q.start].map((u) => u.key).sort()).toEqual(q.right.map((u) => u.key).sort());
          }
        }
  });
  it('дві картки: близько половини питань уже стоять правильно', () => {
    let ready = 0;
    for (let s = 1; s <= 20; s++) for (const { questions } of orderRounds(units, { level: 'easy', count: 16, size: 2 }, seeded(s))) ready += questions.filter((q) => q.start[0] === q.right[0]).length;
    expect(ready).toBeGreaterThan(320 * 0.35);
    expect(ready).toBeLessThan(320 * 0.65);
  });
  it('картка стає на нове місце, решта зсувається', () => {
    expect(move(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(move(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c']);
    expect(move(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    const list = [0, 1, 2, 3, 4];
    for (const from of list) for (const to of list) list.forEach((i) => expect(move(list, from, to)[movedIndex(i, from, to)]).toBe(i));
  });
  it('бали - частка карток на своїх місцях', () => {
    const r = units.filter((u) => ['NZ', 'JP', 'FR', 'BR'].includes(u.key));
    expect(orderPoints(r, r)).toBe(100);
    expect(orderPoints(move(r, 0, 1), r)).toBe(50);
    expect(orderPoints([...r.slice(1), r[0]!], r)).toBe(0);
  });
});

describe('погода', () => {
  it('без даних, застаріле чи невідоме - місце не в грі', () => {
    const u = units[0]!;
    const one = (row: unknown) => weatherOf({ v: 1, places: { [u.weather]: row } } as WeatherFile, u, NOW);
    expect(one([5, 'rain', at])).toEqual({ tempC: 5, kind: 'rain' });
    expect(one([5, 'rain', NOW / 1000 - 3 * 3600])).toBeNull();
    expect(one([5, 'frogs', at])).toBeNull();
    expect(weatherOf({ v: 1, places: {} }, u, NOW)).toBeNull();
    expect(withWeather(units, { v: 1, places: {} }, NOW)).toEqual([]);
  });
  it('температура: ближче - більше; Фаренгейт рахується так само чесно', () => {
    expect(temperaturePoints(20, 20.3, false)).toBe(100);
    expect(temperaturePoints(17, 20, false)).toBe(85);
    expect(temperaturePoints(45, 20, false)).toBe(0);
    expect(shownTemp(20, true)).toBe(68);
    expect(temperaturePoints(59, 20, true)).toBe(75);
    expect([0, 1, 2].map((h) => withHints(100, h))).toEqual([100, 80, 60]);
    const all = temperatureRounds(withWeather(units, file(() => 'sun'), NOW), { level: 'all', count: 'all' });
    expect(all.flatMap((r) => r.questions)).toHaveLength(units.length);
  });
  it('три відповіді; мокрий сніг не питаємо', () => {
    expect(['rain', 'heavy-rain', 'thunder', 'snow', 'heavy-snow', 'sun', 'fog', 'night', 'sleet'].map((k) => skyOf(k as WeatherKind))).toEqual(['rain', 'rain', 'rain', 'snow', 'snow', 'dry', 'dry', 'dry', null]);
  });
  const count = (list: WeatherQuestion[]) => ['rain', 'snow', 'dry'].map((s) => list.filter((q) => skyOf(q.now.kind) === s).length);
  it('порівну кожного виду, скільки дозволяє погода', () => {
    const kinds: WeatherKind[] = ['rain', 'snow', 'sun', 'sun', 'sleet', 'cloud'];
    const even = count(balanced(withWeather(units, file((i) => kinds[i % 6]!), NOW), 9, seeded(1)));
    expect(even).toEqual([3, 3, 3]);
    const oneSnow = count(balanced(withWeather(units, file((i) => (i === 0 ? 'snow' : i % 2 ? 'rain' : 'sun')), NOW), 9, seeded(2)));
    expect(oneSnow).toEqual([4, 1, 4]);
    expect(count(balanced(withWeather(units, file(() => 'sun'), NOW), 8, seeded(3)))).toEqual([0, 0, 8]);
  });
});

describe('сховище', () => {
  beforeEach(() => localStorage.clear());
  const choices = { level: ['all', 'easy'], count: [8, 16, 'all'] } as const;
  it('типові, збережені й зіпсовані налаштування', () => {
    expect(readSettings('scene', choices)).toEqual({ level: 'all', count: 8 });
    writeSettings('scene', { level: 'easy', count: 'all' });
    expect(readSettings('scene', choices)).toEqual({ level: 'easy', count: 'all' });
    localStorage.setItem('t2f:games:scene', '{"level":"zzz","count":16}');
    expect(readSettings('scene', choices)).toEqual({ level: 'all', count: 16 });
    localStorage.setItem('t2f:games:scene', '[broken');
    expect(readSettings('scene', choices)).toEqual({ level: 'all', count: 8 });
  });
  it('найкращий результат лише росте', () => {
    const k = bestKey('order', { size: 4, level: 'all' });
    expect(readBest(k)).toBeNull();
    expect(saveBest(k, { points: 50, max: 100 })).toBe(true);
    expect(saveBest(k, { points: 40, max: 100 })).toBe(false);
    expect(readBest(k)).toEqual({ points: 50, max: 100 });
    expect([0, 40, 65, 85].map((p) => verdict(p, 100))).toEqual([0, 1, 2, 3]);
  });
});

describe('посилання з налаштуваннями', () => {
  const choices = { unit: ['c', 'f'], level: ['all', 'hard'], count: [8, 16, 'all'] } as const;
  it('друг отримує ту саму гру; °C/°F лишається його власним', () => {
    const q = settingsQuery({ unit: 'f', level: 'hard', count: 16 }, ['unit']);
    expect(q).toBe('level=hard&count=16');
    expect(settingsFromSearch(`?${q}`, choices)).toEqual({ level: 'hard', count: 16 });
  });
  it('чуже й невідоме в адресі не діє', () => {
    expect(settingsFromSearch('?level=x&count=9&fbclid=1', choices)).toEqual({});
  });
});

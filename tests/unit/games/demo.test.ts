import { describe, expect, it } from 'vitest';
import { DEMO, homeGames } from '@/lib/games/page';

/** Демо ігор на головній: місця задано вручну, тож тут ловимо зниклий ключ або питання без однієї правильної відповіді. */
describe('демо ігор на головній', () => {
  const { units } = homeGames();
  const of = (key: string) => units.find((u) => u.key === key);

  it('усі місця є в іграх, зайвих у сторінці немає', () => {
    const keys = [...DEMO.scene.flatMap((q) => q.options), ...DEMO.order.flat(), ...DEMO.temperature, ...DEMO.weather];
    expect(keys.filter((k) => !of(k))).toEqual([]);
    expect(units.length).toBe(new Set<string>(keys).size);
  });
  it('сцени - Сідней, Дубай, Нью-Йорк; відповідь серед чотирьох різних варіантів', () => {
    expect(DEMO.scene.map((q) => of(q.answer)!.cityId)).toEqual(['sydney', 'dubai', 'new-york']);
    for (const q of DEMO.scene) {
      expect(new Set<string>(q.options).size).toBe(4);
      expect(q.options as readonly string[]).toContain(q.answer);
    }
  });
  it('порядок однозначний і спершу лежить неправильно', () => {
    for (const set of DEMO.order) {
      const at = set.map((k) => of(k)!.midnight);
      expect(new Set(at).size).toBe(set.length);
      expect(at).not.toEqual([...at].sort((a, b) => a - b));
    }
  });
});

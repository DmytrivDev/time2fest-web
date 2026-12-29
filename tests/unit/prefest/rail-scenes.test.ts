/** «Розклад головної сторінки»: кожна картка має свою сцену місця (рішення власника 2026-12-29). */
import { describe, expect, it } from 'vitest';
import { getData } from '@/lib/data/load';
import { PRELAUNCH_CELEBRATIONS } from '@/lib/prelaunch/celebrations';
import { railSceneKey } from '@/lib/scene/railSceneKey';
import { railScenes } from '@/lib/scene/railScenes';

describe('сцени карток розкладу', () => {
  it('є в усіх 18 карток, і жодна не повторюється', () => {
    const scenes = railScenes(getData());
    const src = PRELAUNCH_CELEBRATIONS.map((c) => scenes[railSceneKey(c)]?.src);
    expect(src.every((x) => x?.startsWith('/scenes/'))).toBe(true);
    expect(new Set(src).size).toBe(18);
  });
});

/** «Вгадай сцену»: питання, варіанти, підказки й бали. */
import { rounds, shuffle, take, type Count, type LevelChoice, type Rnd, type Round } from './pick';
import type { GameUnit } from './types';

export type SceneMode = 'options' | 'typing';
export interface SceneQuestion {
  answer: GameUnit;
  /** Чотири варіанти (лише режим варіантів). */
  options: GameUnit[];
}

export const OPTIONS = 4;
/** Бали за спробами в режимі введення: одразу, після континенту, після поясу. */
export const TYPING_POINTS = [100, 60, 30] as const;
export const typingPoints = (wrong: number): number => TYPING_POINTS[wrong] ?? 0;

/** Варіанти - лише з рівня відповіді, перемішані. */
export function sceneOptions(answer: GameUnit, level: readonly GameUnit[], rnd?: Rnd): GameUnit[] {
  const others = shuffle(level.filter((u) => u.key !== answer.key), rnd).slice(0, OPTIONS - 1);
  return shuffle([answer, ...others], rnd);
}

export function sceneRounds(units: readonly GameUnit[], o: { level: LevelChoice; count: Count; mode: SceneMode }, rnd?: Rnd): Round<SceneQuestion>[] {
  return rounds(o.level, (level) => {
    const pool = units.filter((u) => u.level === level && !u.noScene);
    return take(shuffle(pool, rnd), o.count).map((answer) => ({ answer, options: o.mode === 'options' ? sceneOptions(answer, pool, rnd) : [] }));
  });
}

/** Список відповідей після помилок: спершу весь світ, далі континент, далі ще й пояс. Уже названі зникають. */
export function narrowed(units: readonly GameUnit[], answer: GameUnit, tried: readonly string[], hints: number): GameUnit[] {
  return units.filter(
    (u) => !tried.includes(u.key) && (hints < 1 || u.continent === answer.continent) && (hints < 2 || u.offset === answer.offset),
  );
}

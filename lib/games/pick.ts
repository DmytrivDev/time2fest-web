/** Випадковий добір для ігор. `rnd` - для тестів; типово `Math.random`. */
import { LEVELS, type Level } from './types';

export type Rnd = () => number;

export function shuffle<T>(list: readonly T[], rnd: Rnd = Math.random): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** Який рівень грати: усі по черзі (від легкого до важкого) чи один. */
export type LevelChoice = Level | 'all';
export const levelsOf = (choice: LevelChoice): readonly Level[] => (choice === 'all' ? LEVELS : [choice]);

/** Скільки питань на рівень: число або `all` - кожна одиниця рівня. */
export type Count = number | 'all';
export const take = <T>(list: readonly T[], count: Count): T[] => (count === 'all' ? [...list] : list.slice(0, count));

export interface Round<Q> {
  level: Level;
  questions: Q[];
}
/** Рівні без жодного питання зникають (немає погоди для них). */
export const rounds = <Q>(choice: LevelChoice, build: (level: Level) => Q[]): Round<Q>[] =>
  levelsOf(choice)
    .map((level) => ({ level, questions: build(level) }))
    .filter((r) => r.questions.length > 0);

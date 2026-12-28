/** «Розстав за Новим роком»: порядок одиниць за моментом півночі. */
import { rounds, shuffle, type LevelChoice, type Rnd, type Round } from './pick';
import type { GameUnit } from './types';

export type OrderSize = 2 | 4 | 8;
export interface OrderQuestion {
  /** Правильний порядок: перший зустрічає Новий рік раніше за всіх. */
  right: GameUnit[];
  /** Як картки лежать на початку: дві - навмання (буває, що вже правильно), 4 і 8 - ніколи не правильно. */
  start: GameUnit[];
}

/** `size` одиниць рівня, у кожної - своя північ; `avoid` - набір попереднього питання. */
export function orderSet(pool: readonly GameUnit[], size: number, rnd?: Rnd, avoid: ReadonlySet<string> = new Set()): GameUnit[] {
  const used = new Set<number>();
  const out: GameUnit[] = [];
  const mixed = shuffle(pool, rnd);
  // Спершу ті, кого щойно не було.
  for (const u of [...mixed.filter((x) => !avoid.has(x.key)), ...mixed.filter((x) => avoid.has(x.key))]) {
    if (out.length === size) break;
    if (used.has(u.midnight)) continue;
    used.add(u.midnight);
    out.push(u);
  }
  return out;
}

export function orderQuestion(set: readonly GameUnit[], rnd?: Rnd): OrderQuestion {
  const right = [...set].sort((a, b) => a.midnight - b.midnight);
  let start = shuffle(right, rnd);
  // З двома картками «ніколи не правильно» означало б «завжди поміняй місцями» (правка власника 28.12.2026).
  if (right.length > 2 && start.every((u, i) => u === right[i])) start = [...start.slice(1), start[0]!];
  return { right, start };
}

export function orderRounds(units: readonly GameUnit[], o: { level: LevelChoice; count: number; size: OrderSize }, rnd?: Rnd): Round<OrderQuestion>[] {
  return rounds(o.level, (level) => {
    const pool = units.filter((u) => u.level === level);
    let last = new Set<string>();
    return Array.from({ length: o.count }, () => {
      const set = orderSet(pool, o.size, rnd, last);
      last = new Set(set.map((u) => u.key));
      return orderQuestion(set, rnd);
    });
  });
}

/** 100 за все на своїх місцях, інакше частка карток на своїх місцях. */
export function orderPoints(placed: readonly GameUnit[], right: readonly GameUnit[]): number {
  return Math.round((100 * placed.filter((u, i) => u.key === right[i]?.key).length) / right.length);
}

/** Переставляє картку з місця `from` на місце `to`: решта зсувається, звільняючи його (рішення власника 28.12.2026). */
export function move<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}
/** На якому місці опиниться картка `i` після `move(from, to)`. */
export function movedIndex(i: number, from: number, to: number): number {
  if (i === from) return to;
  if (from < i && i <= to) return i - 1;
  return to <= i && i < from ? i + 1 : i;
}

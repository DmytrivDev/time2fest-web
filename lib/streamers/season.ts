/** Коли в чаті є вкладка «Стрімери» (SPEC-27): усюди, де чат уже показано, до останньої півночі свята. Чат відкриває статус сайту, тож власної межі початку немає. */
import type { Ms } from '@/lib/data/types';

export function streamersTabOpen(now: Ms, midnights: readonly { midnightMs: Ms }[]): boolean {
  if (now <= 0 || midnights.length === 0) return false;
  return now <= Math.max(...midnights.map((z) => z.midnightMs));
}

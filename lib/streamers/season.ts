/** Коли в чаті є вкладка «Стрімери» (SPEC-27): від відкриття чату - 10 годин до першої півночі (31.12, 00:00 UTC, рішення власника 2026-12-18) - до останньої півночі свята. */
import type { Ms } from '@/lib/data/types';

export const CHAT_OPENS_BEFORE_MS = 10 * 3_600_000;

export function streamersTabOpen(now: Ms, midnights: readonly { midnightMs: Ms }[]): boolean {
  if (now <= 0 || midnights.length === 0) return false;
  const all = midnights.map((z) => z.midnightMs);
  return now >= Math.min(...all) - CHAT_OPENS_BEFORE_MS && now <= Math.max(...all);
}

/** Quiet mode of the chat (owner decision 2026-12-29), ring 1: pure. A score is stored as a percent, 0 … 100. */

/** The stored percent of a score 0 … 1; `null` stays `null`. */
export function depthPercent(score: number | null): number | null {
  return score === null || !Number.isFinite(score) ? null : Math.min(100, Math.max(0, Math.round(score * 100)));
}

/** Whether a comment says too little for quiet mode: strictly below the mark. `undefined` = no score or no mark. */
export function isBrief(depth: number | null | undefined, markPercent: number | undefined): boolean | undefined {
  return depth === null || depth === undefined || markPercent === undefined ? undefined : depth < markPercent;
}

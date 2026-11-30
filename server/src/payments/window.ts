/**
 * A cross-node sliding count in the fast store (SPEC-17 [П-8], [П-9]): hits go to buckets keyed by the SERVER clock
 * (NFR-6), so a window over "now" is the sum of the last buckets whatever the wall time; the wall TTL only cleans up.
 * Resolution is one bucket (the window is `windowMs` ± `bucketMs`).
 */
import type { FastStore } from '../ports';

export interface SlidingWindow {
  /** Counts one hit at `now` and returns the window's count after it. */
  hit(now: number): Promise<number>;
  /** The window's count at `now`. */
  count(now: number): Promise<number>;
  /** Forgets every bucket (tests, a fresh start). */
  clear(): Promise<void>;
}

export function slidingWindow(fast: () => FastStore, prefix: string, windowMs: number, bucketMs: number): SlidingWindow {
  const buckets = Math.ceil(windowMs / bucketMs);
  const keyOf = (b: number) => `${prefix}:${b}`;
  // Twice the window of wall time: enough while the server clock runs with the wall clock.
  const ttl = windowMs * 2 + bucketMs;

  async function count(now: number): Promise<number> {
    const last = Math.floor(now / bucketMs);
    const store = fast();
    let sum = 0;
    for (let b = last - buckets + 1; b <= last; b++) sum += Number((await store.get(keyOf(b))) ?? '0') || 0;
    return sum;
  }

  return {
    async hit(now) {
      await fast().incrWindow(keyOf(Math.floor(now / bucketMs)), ttl);
      return count(now);
    },
    count,
    async clear() {
      await fast().deleteByPrefix(`${prefix}:`);
    },
  };
}

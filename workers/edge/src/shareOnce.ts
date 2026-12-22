// One piece of work per isolate, shared between requests as plain VALUES only. Cloudflare binds every promise to the
// request that created it: awaiting another request's promise throws once that request has ended (seen on the mirror
// 2026-12-23: a client that left made `/api/live/chains` answer 1101 for everybody). So a follower never touches the leader's
// promise: it looks at the leader's slot on its own timer and takes the work over when the leader is gone.

export type Slot<T> = { startedAt: number; done: false } | { startedAt: number; done: true; value: T };
export type Slots<T> = Map<string, Slot<T>>;

/** How often a waiting request looks at the slot. */
export const SHARE_POLL_MS = 20;

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The value of `run`, started at most once per key among concurrent requests. `run` must not throw (a throw reaches only its
 * own request; followers then do the work themselves). `budgetMs`: past it the leader counts as gone.
 */
export async function shareOnce<T>(slots: Slots<T>, key: string, budgetMs: number, run: () => Promise<T>): Promise<T> {
  // Two rounds: the leader may be gone, then one follower takes over and the others follow that one.
  for (let round = 0; round < 2; round += 1) {
    const slot = slots.get(key);
    if (!slot || slot.done || Date.now() - slot.startedAt > budgetMs) break;
    for (let waited = 0; waited <= budgetMs; waited += SHARE_POLL_MS) {
      await pause(SHARE_POLL_MS);
      const seen = slot as Slot<T>;
      if (seen.done) return seen.value;
      if (slots.get(key) !== slot) break;
    }
    if (slots.get(key) === slot) break;
  }
  const mine: { startedAt: number; done: boolean; value?: T } = { startedAt: Date.now(), done: false };
  slots.set(key, mine as Slot<T>);
  try {
    const value = await run();
    mine.value = value;
    mine.done = true;
    return value;
  } finally {
    if (slots.get(key) === mine) slots.delete(key);
  }
}

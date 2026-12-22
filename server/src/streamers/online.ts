/**
 * «On the site now» (SPEC-27 [С5]), ring 3: one Redis sorted set (member = account id, score = the last beat). Redis down
 * or without sorted sets → nobody is online and a beat is simply lost; nothing else depends on it.
 */
import { STREAMER_ONLINE_MS } from '@time2fest/contracts';
import { DependencyUnavailable, type FastStore } from '../ports';

export const STREAMERS_ONLINE_KEY = 'streamers:online';

export interface StreamersOnline {
  beat(accountId: string, now: number): Promise<void>;
  online(now: number): Promise<ReadonlySet<string>>;
}

async function tolerant<T>(run: () => Promise<T>, down: T): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof DependencyUnavailable) return down;
    throw err;
  }
}

export function createStreamersOnline(fast: () => FastStore): StreamersOnline {
  return {
    beat: (accountId, now) => tolerant(async () => void (await fast().zTouch?.(STREAMERS_ONLINE_KEY, accountId, now, STREAMER_ONLINE_MS)), undefined),
    online: (now) => tolerant(async () => new Set((await fast().zSince?.(STREAMERS_ONLINE_KEY, now - STREAMER_ONLINE_MS)) ?? []), new Set<string>()),
  };
}

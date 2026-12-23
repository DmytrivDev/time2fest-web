import type { Deps } from '../../src/endpoints/types';

const DAY_S = 86_400;

/**
 * Makes the test's Redis report one more day of uptime. The window samples of these tests carry invented instants, so
 * the real uptime says nothing about them: with a Redis started minutes ago (a CI shard) every window would read as
 * `fast-store-restart`. The run id stays real.
 */
export function longRunningFastStore(deps: Deps): void {
  const store = deps.redis;
  const info = store.info?.bind(store);
  if (!info) throw new Error('the fast store has no info()');
  store.info = async () => {
    const real = await info();
    return { ...real, uptimeS: real.uptimeS + DAY_S };
  };
}

/**
 * The rating snapshot runner wiring (SPEC-19 W46): one runner per process root over the rights pool, the fast store
 * lease, the shared catalog view (season, city names, flags; `catalogView.ts`), PB3's board and the public `rating` channel.
 * The application ring must not import endpoints, so the wiring lives here (like `paymentsWiring.ts`).
 */
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { rightsDbOf } from '../auth/pool';
import { processSingleton } from '../platform/singleton';
import { createRatingRunner, type RatingLeaderInfo, type RatingRunner } from '../rating/runner';
import { createRatingStateStore } from '../rating/store';
import { catalogViewOf } from './catalogView';
import { chatSystemOf, ratingOf, rootDepsOf } from './deps';
import type { Deps } from './types';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const runners = processSingleton('deps.ratingRunner', () => new WeakMap<Deps, RatingRunner>());

export function ratingRunnerOf(served: Deps): RatingRunner {
  const deps = rootDepsOf(served);
  let built = runners.get(deps);
  if (built === undefined) {
    // Season, city names and flags come from the shared catalog view (A19-23): the same 30 s cache as the vote service.
    const catalog = async (now: number) => {
      const cat = await catalogViewOf(deps, now);
      const events = new Map(cat.stored.events.map((e) => [str(e.eventId), { cityId: str(e.cityId), iso: str(e.countryIso).toUpperCase() }]));
      return {
        season: cat.season,
        leaderInfo(eventId: string): RatingLeaderInfo {
          const e = events.get(eventId);
          const city = (e && cat.cityName(e.cityId)) || eventId;
          const flagCode = (e && (cat.country(e.iso)?.flagCode || e.iso.toLowerCase())) || 'xx';
          return { city: city.slice(0, 128), flagCode: flagCode.slice(0, 16) };
        },
      };
    };
    built = createRatingRunner({
      state: createRatingStateStore(() => rightsDbOf(deps)),
      fast: () => deps.redis,
      holderId: `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`,
      catalog,
      board: () => ratingOf(deps).service.board(),
      // Without realtime the site polls the public board (PB7); the snapshot is then a no-op, not a failure.
      publish: async (envelope) => {
        const publisher = deps.realtime?.publisher;
        return publisher === undefined || (await publisher.publish('rating', undefined, envelope)).status === 'ok';
      },
      publishSystem: (input) => chatSystemOf(deps).publishSystem(input),
      log: deps.log,
    });
    runners.set(deps, built);
  }
  return built;
}

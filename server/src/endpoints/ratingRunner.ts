/**
 * The rating snapshot runner wiring (SPEC-19 W46): one runner per process root over the rights pool, the fast store
 * lease, the stored catalog (season, city names, flags; cached 30 s), PB3's board and the public `rating` channel.
 * The application ring must not import endpoints, so the wiring lives here (like `paymentsWiring.ts`).
 */
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { rightsDbOf } from '../auth/pool';
import { processSingleton } from '../platform/singleton';
import { createRatingRunner, type RatingLeaderInfo, type RatingRunner } from '../rating/runner';
import { catalogStoreOf, chatSystemOf, ratingOf, rootDepsOf } from './deps';
import type { Deps } from './types';

const runners = processSingleton('deps.ratingRunner', () => new WeakMap<Deps, RatingRunner>());
const CATALOG_TTL_MS = 30_000;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
/** A localized catalog field (`{ uk, … }`) or a plain string → the Ukrainian text (as stamps). */
const ukOf = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'object' && v !== null ? str((v as Record<string, unknown>).uk) : '');

export function ratingRunnerOf(served: Deps): RatingRunner {
  const deps = rootDepsOf(served);
  let built = runners.get(deps);
  if (built === undefined) {
    let cached: { at: number; view: { season: string; leaderInfo(eventId: string): RatingLeaderInfo } } | undefined;
    const catalog = async (now: number) => {
      if (cached !== undefined && now - cached.at < CATALOG_TTL_MS && now >= cached.at) return cached.view;
      const stored = await catalogStoreOf(deps).read();
      const cities = new Map(stored.cities.map((c) => [str(c.cityId), ukOf(c.name)]));
      const flags = new Map(stored.countries.map((c) => [str(c.iso).toUpperCase(), str(c.flagCode)]));
      const events = new Map(stored.events.map((e) => [str(e.eventId), { cityId: str(e.cityId), iso: str(e.countryIso).toUpperCase() }]));
      const view = {
        season: stored.season?.key ?? '',
        leaderInfo(eventId: string): RatingLeaderInfo {
          const e = events.get(eventId);
          const city = (e && cities.get(e.cityId)) || eventId;
          const flagCode = (e && (flags.get(e.iso) || e.iso.toLowerCase())) || 'xx';
          return { city: city.slice(0, 128), flagCode: flagCode.slice(0, 16) };
        },
      };
      cached = { at: now, view };
      return view;
    };
    built = createRatingRunner({
      db: () => rightsDbOf(deps),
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

/**
 * Rating test door (SPEC-19 W46; AC-48, AC-49). Part of the doors module: loaded only through the dynamic doors
 * `import()`, so it exists only in the `test` class with `T2F_TEST_DOORS=1`.
 *
 * - `POST /api/_test/rating-tick {now?}` — one tick of the snapshot runner at a substitute server-clock `now` (ISO;
 *   default the test clock), answering `{result: 'busy'|'idle'|'published'|'failed', published, leader?}`.
 *
 * `reset` empties `rating_votes` and `rating_state` (`clearRatingTables`).
 */
import { z } from 'zod';
import { rightsDbOf } from '../auth/pool';
import { ratingRunnerOf } from '../endpoints/ratingRunner';
import type { Deps } from '../endpoints/types';
import type { DoorRow } from './registry';

export const RatingTickBodySchema = z.object({ now: z.string().datetime({ offset: true }).optional() }).strict();

/** Empties the rating tables (reset door). */
export async function clearRatingTables(deps: Deps): Promise<void> {
  if (!deps.auth) return;
  await (await rightsDbOf(deps)).query('DELETE FROM rating_votes; DELETE FROM rating_state;');
}

export const ratingTickDoor: DoorRow = {
  key: 'rating-tick',
  method: 'POST',
  path: '/api/_test/rating-tick',
  body: RatingTickBodySchema,
  async handler(ctx) {
    const { now } = ctx.body as z.infer<typeof RatingTickBodySchema>;
    const at = now === undefined ? ctx.deps.clock.now() : Date.parse(now);
    return { ok: true, value: await ratingRunnerOf(ctx.deps).tick(at) };
  },
};

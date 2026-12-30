/**
 * `POST /api/site-stats/ingest` («Статистика», owner decision 2026-12-30): once a minute the edge's cron brings the visit totals of
 * the last two days (`workers/edge/src/visits.ts`). Not for browsers: the body must be signed with the edge secret, because the
 * edge forwards any public `/api/*` request with its own secret header. Counts only; the answer carries the owner's switch.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { rightsDbOf } from '../auth/pool';
import { delivered, limited, saveDays, saveMinutes, type DayRow } from '../stats/store';
import { failure } from './pipeline';
import type { RouteRow } from './types';

export const STATS_SIGN_HEADER = 'x-t2f-stats-sign';
/** 250 countries × 2 days and 6 hours of minutes take about 20 KB. */
export const STATS_MAX_BYTES = 131_072;
/** How far the body's own time may be from ours. */
const FRESH_MS = 10 * 60_000;

const count = z.number().int().min(0).max(100_000_000);
const body = z.object({
  at: z.number(),
  days: z
    .array(
      z.object({
        day: z.iso.date(),
        rows: z.array(z.tuple([z.string().regex(/^(\*|[A-Z][A-Z0-9])$/), count, count])).max(400),
        steps: z.record(z.string().regex(/^share-[a-z]{1,16}$/), count),
      }),
    )
    .max(3),
  minutes: z.array(z.tuple([count, count])).max(500),
});

function signed(raw: Buffer, sign: string | null, secrets: readonly unknown[]): boolean {
  if (sign === null || !/^[0-9a-f]{64}$/.test(sign)) return false;
  const got = Buffer.from(sign, 'hex');
  let ok = false;
  for (const secret of secrets) {
    if (typeof secret !== 'string') continue;
    const want = createHmac('sha256', secret).update('site-stats\n').update(raw).digest();
    ok = timingSafeEqual(got, want) || ok;
  }
  return ok;
}

export const siteStatsIngestRoute: RouteRow = {
  key: 'site-stats-ingest',
  method: 'POST',
  path: '/api/site-stats/ingest',
  needs: ['db'],
  noDeviceCookie: true,
  sameOriginExempt: true,
  rawBody: true,
  maxBodyBytes: STATS_MAX_BYTES,
  rateLimit: 'site-stats-ingest',
  async handler(ctx) {
    const raw = ctx.rawBody ?? Buffer.alloc(0);
    const { T2F_EDGE_SECRET: secret, T2F_EDGE_SECRET_PREVIOUS: previous } = ctx.env.vars;
    if (!signed(raw, ctx.req.headers.get(STATS_SIGN_HEADER), [secret, previous])) return failure('forbidden');
    let json: unknown;
    try {
      json = JSON.parse(raw.toString('utf8'));
    } catch {
      return failure('validation', { reason: 'invalid-input' });
    }
    const got = body.safeParse(json);
    // The edge runs on real time, so the server's own (movable on test sites) clock is not compared with it.
    const now = ctx.deps.ops?.clock.now() ?? ctx.clock.now();
    if (!got.success || Math.abs(now - got.data.at) > FRESH_MS) return failure('validation', { reason: 'invalid-input' });
    const days: DayRow[] = got.data.days.flatMap(({ day, rows, steps }) => [
      ...rows.map(([country, n, people]) => ({ day, metric: 'visits', country, n, people })),
      ...Object.entries(steps).map(([metric, n]) => ({ day, metric, country: '*', n, people: 0 })),
    ]);
    const minutes = got.data.minutes.map(([minute, n]) => ({ metric: 'visits', minute, n }));
    const since = minutes.length > 0 ? Math.min(...minutes.map((m) => m.minute)) * 60_000 : null;
    try {
      const enabled = await limited(await rightsDbOf(ctx.deps), async (q) => {
        await saveDays(q, days);
        await saveMinutes(q, minutes);
        return delivered(q, now, since);
      });
      return { ok: true, value: { enabled } };
    } catch (err) {
      ctx.log.warn({ event: 'site-stats-ingest', result: 'failed', err });
      return failure('unavailable');
    }
  },
};

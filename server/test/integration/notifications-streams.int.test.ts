/**
 * SPEC-21b — «a stream has gone on air in a country of my schedule» against the real Postgres, the seeded catalog and
 * stored sources (`notifications/streams.ts`):
 * - an ordinary place waits for T−30, a headline place is told at once and only about its main celebration; nothing after
 *   midnight + 10 min; not live → nothing;
 * - pass and schedule are required; each class obeys its switch, webcams are off until asked for;
 * - one item per event and class: a flapping or replaced stream and a restarted process add nothing;
 * - the T−15 `live` item is not added to who already has the main stream; who has only TV still gets it;
 * - an idle pass reads one row; a busy lease does nothing; 5 000 holders in one pass.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HEADLINE_EVENTS } from '@time2fest/rules/schedule';
import { HOWTO_BEFORE } from '@time2fest/rules/time';
import type { LiveEvent } from '../../src/domain/live/moment';
import { firstOpenSeason } from '../../src/domain/rights/passSeason';
import { liveOf, seasonCtxOf } from '../../src/endpoints/deps';
import { streamNotifierOf } from '../../src/endpoints/streamNotifier';
import { NOTIF_LIVE_ACTION } from '../../src/notifications/live';
import type { StreamNotifDeps } from '../../src/notifications/streams';
import { momentActionsFor } from '../../src/registries/moments';
import { printMeasure } from './measure';
import { bootHarness, captureLog, MIN, type Harness } from './scheduler-support';

describe('notifications: streams on air', { timeout: 300_000 }, () => {
  let h: Harness;
  let season = '';
  let place: LiveEvent;
  let headline: LiveEvent;
  let sources: { sourceId: string; eventId: string; kind: string; order: number; live: boolean; city?: object }[] = [];
  const made: string[] = [];

  const fresh = async () => {
    await h.deps.redis.deleteByPrefix('notif:streams:');
  };
  /** A notifier over the real events and tables; the sources are given here, so no other suite's rows matter. */
  const notifier = (over: Partial<StreamNotifDeps> = {}) =>
    streamNotifierOf(h.deps, {
      version: async () => version,
      chains: async (events) =>
        events.map((e) => ({
          eventId: e.eventId,
          sources: sources
            .filter((s) => s.eventId === e.eventId)
            .sort((a, b) => a.order - b.order)
            .map((s) => ({ id: s.sourceId, order: s.order, kind: s.kind, isLive: s.live, ...(s.city ? { city: { key: 'x', name: s.city } } : {}) }) as never),
        })),
      ...over,
    });
  let version = 0;
  const put = (e: LiveEvent, kind: 'main' | 'tv' | 'webcam', live = true, city?: object) => {
    version += 1;
    sources.push({ sourceId: randomUUID(), eventId: e.eventId, kind, order: { main: 10, tv: 500, webcam: 1_000 }[kind], live, ...(city ? { city } : {}) });
  };

  async function subject(schedule: string[], opts: { pass?: boolean; kinds?: Record<string, boolean> } = {}): Promise<string> {
    const id = randomUUID();
    made.push(id);
    if (opts.pass !== false)
      await h.pool.query(`INSERT INTO passes (season, source, grant_ref, attached_user_id, issued_at, attached_at) VALUES ($1, 'purchase', $2, $3::uuid, now(), now())`, [season, `st-${id}`, id]);
    await h.pool.query(`INSERT INTO profiles (subject_id, schedule, updated_at) VALUES ($1, $2::text[], now())`, [id, schedule]);
    if (opts.kinds)
      await h.pool.query(`INSERT INTO notif_settings (subject, enabled, kinds, updated_at) VALUES ($1, true, $2::jsonb, 0)`, [id, JSON.stringify({ live: true, stamp: true, reply: true, goal: true, streak: true, ...opts.kinds })]);
    return id;
  }
  const items = async (s: string) =>
    (await h.pool.query<{ key: string; kind: string; params: Record<string, unknown>; href: string }>('SELECT key, kind, params, href FROM notifications WHERE subject = $1 ORDER BY key', [s])).rows;
  const keys = async (s: string) => (await items(s)).map((i) => i.key);
  const key = (e: LiveEvent, cls: string) => `stream:${season}:${e.eventId}:${cls}`;

  beforeAll(async () => {
    h = await bootHarness();
    const events = (await liveOf(h.deps).events.events()).filter((e) => !e.hidden && !e.nonMidnight);
    headline = events.find((e) => HEADLINE_EVENTS.has(e.eventId)) as LiveEvent;
    place = events.find((e) => !HEADLINE_EVENTS.has(e.eventId) && e.country && e.moment !== headline.moment) as LiveEvent;
    expect(events.filter((e) => HEADLINE_EVENTS.has(e.eventId))).toHaveLength(HEADLINE_EVENTS.size);
    season = firstOpenSeason(place.moment, seasonCtxOf(h.deps));
  }, 120_000);
  beforeEach(async () => {
    sources = [];
    await fresh();
  });
  afterAll(async () => {
    if (h) {
      await fresh();
      await h.pool.query('DELETE FROM notifications WHERE subject = ANY($1::text[])', [made]);
      await h.pool.query('DELETE FROM notif_settings WHERE subject = ANY($1::text[])', [made]);
      await h.pool.query('DELETE FROM profiles WHERE subject_id = ANY($1::text[])', [made]);
      await h.pool.query('DELETE FROM passes WHERE attached_user_id = ANY($1::uuid[])', [made]);
    }
    await h?.close();
  }, 120_000);

  it('an ordinary place: the celebration at T−60, TV at T−30, a webcam at T−10, by the switches; without a pass or a schedule nothing', async () => {
    const holder = await subject([place.eventId]);
    const all = await subject([place.eventId], { kinds: { streamWebcam: true } });
    const mainOnly = await subject([place.eventId], { kinds: { streamTv: false } });
    const off = await subject([place.eventId], { kinds: { live: false, streamWebcam: true } });
    const free = await subject([place.eventId], { pass: false });
    const other = await subject(['evt_other']);
    const city = { uk: 'Вальпараїсо', en: 'Valparaíso', es: 'Valparaíso', fr: 'Valparaíso' };
    put(place, 'main', false);
    put(place, 'main', true, city);
    put(place, 'tv');
    put(place, 'webcam');
    const n = notifier();
    expect(await n.tick(place.moment - 61 * MIN)).toEqual({ result: 'ran', created: 0 });
    expect((await n.tick(place.moment - 60 * MIN)).result).toBe('ran');
    expect(await keys(all)).toEqual([key(place, 'main')]);
    // The window opens without any change of the streams.
    expect((await n.tick(place.moment - 30 * MIN)).result).toBe('ran');
    expect(await keys(holder)).toEqual([key(place, 'main'), key(place, 'tv')]);
    expect(await keys(all)).toEqual([key(place, 'main'), key(place, 'tv')]);
    expect((await n.tick(place.moment - 10 * MIN)).result).toBe('ran');
    expect(await keys(all)).toEqual([key(place, 'main'), key(place, 'tv'), key(place, 'webcam')]);
    expect(await keys(mainOnly)).toEqual([key(place, 'main')]);
    for (const s of [off, free, other]) expect(await items(s)).toEqual([]);
    const [main, tv] = await items(holder);
    expect(main).toMatchObject({ kind: 'live', params: { eventId: place.eventId, midnight: place.moment, stream: { class: 'main', city } } });
    expect(main?.href).toContain(`?e=${encodeURIComponent(place.eventId)}`);
    expect(tv?.params.stream).toEqual({ class: 'tv' });
  });

  it('a headline place: the main celebration at once, its TV at T−30', async () => {
    const s = await subject([headline.eventId]);
    put(headline, 'tv');
    const n = notifier();
    await n.tick(headline.moment - 180 * MIN);
    expect(await keys(s)).toEqual([]);
    put(headline, 'main');
    await n.tick(headline.moment - 179 * MIN);
    expect(await keys(s)).toEqual([key(headline, 'main')]);
    await n.tick(headline.moment - 30 * MIN);
    expect(await keys(s)).toEqual([key(headline, 'main'), key(headline, 'tv')]);
  });

  it('up to 10 minutes after midnight, not later', async () => {
    const s = await subject([place.eventId]);
    put(place, 'tv');
    await notifier().tick(place.moment + 11 * MIN);
    expect(await keys(s)).toEqual([]);
    await notifier().tick(place.moment + 9 * MIN);
    expect(await keys(s)).toEqual([key(place, 'tv')]);
  });

  it('a stream that drops, comes back or is replaced, and a restart without the marks, add nothing', async () => {
    const s = await subject([place.eventId]);
    put(place, 'main');
    const at = place.moment - 20 * MIN;
    const n = notifier();
    expect((await n.tick(at)).created).toBeGreaterThan(0);
    sources = [];
    put(place, 'main');
    expect((await n.tick(at + MIN)).created).toBe(0);
    await fresh();
    expect((await notifier().tick(at + 2 * MIN)).created).toBe(0);
    expect(await keys(s)).toEqual([key(place, 'main')]);
  });

  it('a failure in the middle is repeated by the next pass', async () => {
    const s = await subject([place.eventId]);
    put(place, 'main');
    let fail = true;
    const n = notifier({
      db: async () => {
        if (fail) throw new Error('down');
        return h.pool as never;
      },
    });
    const at = place.moment - 20 * MIN;
    await expect(n.tick(at)).rejects.toThrow('down');
    expect(await keys(s)).toEqual([]);
    fail = false;
    expect((await n.tick(at + 1_000)).created).toBeGreaterThan(0);
    expect(await keys(s)).toEqual([key(place, 'main')]);
  });

  it('T−15: no `live` item for who has the main stream; who has only TV gets it', async () => {
    const action = momentActionsFor('test').find((r) => r.key === NOTIF_LIVE_ACTION);
    const moment = (await h.moments()).find((m) => m.kind === 'event-reminder' && m.eventId === place.eventId);
    if (!action || !moment) throw new Error('no reminder of the place');
    const told = await subject([place.eventId]);
    const noMain = await subject([place.eventId], { kinds: { streamMain: false } });
    put(place, 'main');
    put(place, 'tv');
    await notifier().tick(place.moment - 20 * MIN);
    const at = place.moment - HOWTO_BEFORE;
    await action.run({ action: NOTIF_LIVE_ACTION, at, moments: [moment], consequenceId: randomUUID(), now: at, lateMs: 0, runEpoch: 0 }, { cls: 'test', log: captureLog().log });
    expect(await keys(told)).toEqual([key(place, 'main'), key(place, 'tv')]);
    expect(await keys(noMain)).toEqual([`live:${season}:${place.eventId}`, key(place, 'tv')]);
  });

  it('idle: only the version is read; a held lease does nothing', async () => {
    let reads = 0;
    const events = await liveOf(h.deps).events.events();
    const n = notifier({ events: async () => ((reads += 1), events) });
    const at = place.moment - 25 * MIN;
    expect((await n.tick(at)).result).toBe('ran');
    expect((await n.tick(at + 10_000)).result).toBe('idle');
    expect(reads).toBe(1);
    version += 1;
    expect((await n.tick(at + 20_000)).result).toBe('ran');
    expect((await n.tick(at + 81_000)).result).toBe('ran');
    await h.deps.redis.set('notif:streams:lease', 'another', 60_000);
    expect((await n.tick(at + 200_000)).result).toBe('busy');
    expect(await h.deps.redis.get('notif:streams:lease')).toBe('another');
  });

  it('the wired reads: the stored state and sources of the real tables', async () => {
    expect((await streamNotifierOf(h.deps).tick(place.moment - 25 * MIN)).result).toBe('ran');
  });

  it('5 000 holders of one place in one pass', async () => {
    await h.pool.query(
      `WITH s AS (SELECT gen_random_uuid() AS id FROM generate_series(1, 5000)),
            p AS (INSERT INTO passes (season, source, grant_ref, attached_user_id, issued_at, attached_at)
                  SELECT $1, 'purchase', 'stload-' || id::text, id, now(), now() FROM s RETURNING attached_user_id)
       INSERT INTO profiles (subject_id, schedule, updated_at) SELECT attached_user_id::text, $2::text[], now() FROM p`,
      [season, [place.eventId]],
    );
    made.push(...(await h.pool.query<{ id: string }>(`SELECT attached_user_id::text AS id FROM passes WHERE grant_ref LIKE 'stload-%'`)).rows.map((r) => r.id));
    put(place, 'main');
    const t = performance.now();
    const { created } = await notifier().tick(place.moment - 10 * MIN);
    const ms = performance.now() - t;
    printMeasure('notif-streams-5k', [ms]);
    expect(created).toBeGreaterThanOrEqual(5_000);
    expect(ms).toBeLessThan(60_000);
  });
});

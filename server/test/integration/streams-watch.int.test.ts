/**
 * The sources watch on the worktree's test database (SPEC-21a W25), run through the container path
 * (`streamsWatchOf`) with a test clock, the fake YouTube on port 0 and events of this run. The streams store is scoped
 * to the ids of the current test (other rows of the shared test database are never read or written by the pass).
 * Ids are synthetic per run; every row of the run is removed afterwards. Each test has its own winter quota day, so
 * the day boundary is 08:00 UTC.
 * - AC-26 schedule (6 h outside → 1 read; −6 h … +1 h → 7 reads; new video → candidate `playlist`);
 * - AC-27 +31 d → 1 `channels.list`; channel deleted → `off` + journal row (actor system);
 * - AC-28 search with 2 ids → 1 call, 2 candidates `search`; a `proposed` candidate of the event → no search;
 * - AC-30 `quotaExceeded` → zero calls until 08:00 UTC, candidates unchanged;
 * - AC-13 fake down → unchecked candidate checked on the next pass once it is back;
 * - AC-3 blacklisted channel via playlist and search → `rejected/blacklisted`;
 * - AC-46 +31 d: no YouTube field older than 30 d, a rejected candidate archived with our fields only;
 * - SPEC-21b: the world-wide search (a stranger's and a small local's stream wait, TV of the list goes on air, a restart asks
 *   no slot twice) and the stored push subscriptions; the searches of single channels run here with `channelSearches`;
 * - NFR-6: no videoId or channelId in any alarm or log line.
 */
import type { StreamsMode } from '@time2fest/contracts';
import type { Payload } from 'payload';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startFakeYoutube } from '../../../fakes/youtube/server.mjs';
import { createPayloadStreamsStore } from '../../src/adapters/payloadStreams';
import { payloadOf, sourcesDepsOf, streamsWatchOf } from '../../src/container';
import { PUSH_ONLY_ORDER, RESERVE_ORDER, type LiveConfig } from '../../src/domain/live/config';
import type { LiveEvent } from '../../src/domain/live/moment';
import { liveOf } from '../../src/endpoints/deps';
import type { Deps, LiveWiring } from '../../src/endpoints/types';
import type { StoredCandidate, StoredStreamChannel, StreamsStore } from '../../src/live/ports';
import { approveCandidate, undoApproval } from '../../src/live/sources';
import type { StreamsWatch, WatchDeps } from '../../src/live/watch';
import type { AlarmInput } from '../../src/ports';
import { testDeps } from './helpers';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MIN = 60_000;
const R = Math.random().toString(36).slice(2, 6).padEnd(4, 'x');
const vid = (n: number) => `${R}w${String(n).padStart(6, '0')}`;
const chid = (n: number) => `UC${R}${String(n).padStart(18, '0')}`;
const YEAR = 2040 + (Date.now() % 50);
const PATH = { videos: '/youtube/v3/videos', channels: '/youtube/v3/channels', playlist: '/youtube/v3/playlistItems', search: '/youtube/v3/search' };

type Row = Record<string, unknown> & { id: number };
interface Fake {
  url: string;
  close(): Promise<void>;
}

describe('streams watch', { timeout: 120_000 }, () => {
  let deps: Deps;
  let payload: Payload;
  let live: LiveWiring;
  let fake: Fake;
  let streams: StreamsStore;
  let now = 0;
  const alarms: AlarmInput[] = [];
  const logs: unknown[] = [];
  const events: LiveEvent[] = [];
  const scope = { channels: new Set<string>(), videos: new Set<string>() };
  const allVideos = new Set<string>();
  const days = new Set<string>();
  const watches: StreamsWatch[] = [];
  /** The mode of this run only: the shared settings row is never written. */
  let mode: StreamsMode = 'review';

  const control = async (path: string, body: unknown) => {
    const res = await fetch(`${fake.url}/_control/${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
    expect(res.status).toBe(200);
  };
  const counts = async () => ((await (await fetch(`${fake.url}/_control/calls`)).json()) as { counts: Record<string, number> }).counts;
  const count = async (path: string) => (await counts())[path] ?? 0;
  /** Winter day `n` of this run at midday UTC (the quota-day boundary is 08:00 UTC). */
  const dayStart = (n: number) => Date.UTC(YEAR, 0, 3 + 2 * n) + 12 * HOUR;

  const useVideos = (...ids: string[]) => ids.forEach((id) => (scope.videos.add(id), allVideos.add(id)));
  const useChannels = (...ids: string[]) => ids.forEach((id) => scope.channels.add(id));

  /** A watched channel of one zone of this run, uploads known now and not due for a refresh. */
  async function seedChannel(channelId: string, zone: string, extra: Partial<StoredStreamChannel> = {}) {
    useChannels(channelId);
    const row: StoredStreamChannel = {
      channelId,
      uploadsPlaylistId: `UU${channelId.slice(2)}`,
      uploadsFetchedAt: now,
      name: channelId,
      kind: 'tv',
      zones: [zone],
      seasons: [],
      priority: 3,
      state: 'watched',
      blacklisted: false,
      blacklistReason: null,
      blacklistSource: null,
      proposedBy: null,
      adminEditedAt: null,
      lastPlaylistAt: null,
      lastSearchAt: null,
      ...extra,
    };
    await live.store.inTransaction(null, (tx) => streams.saveChannel(tx, row));
  }
  async function seedCandidate(c: Partial<StoredCandidate> & Pick<StoredCandidate, 'videoId' | 'state'>, at = now, by = 'owner:owner-1') {
    useVideos(c.videoId);
    const row: StoredCandidate = {
      channelId: null,
      foundBy: ['owner'],
      reason: null,
      eventId: null,
      sourceId: null,
      liveBroadcastContent: null,
      scheduledStartTime: null,
      embeddable: null,
      privacyStatus: null,
      ytFetchedAt: null,
      checkedAt: null,
      stateChangedAt: at,
      stateChangedBy: 'owner:owner-1',
      evidenceUrl: null,
      note: null,
      ...c,
    };
    await live.store.inTransaction(null, (tx) => streams.saveCandidate(tx, row, by, at));
  }
  const candidate = async (videoId: string) => (await streams.candidates({ videoIds: [videoId] }))[0];
  const channel = async (channelId: string) => (await streams.channels({ channelIds: [channelId] }))[0];

  /** The searches of single channels are on and the world-wide ones off, unless a test says otherwise. */
  function watch(cfg: Partial<LiveConfig> = {}, extra: Partial<WatchDeps> = {}): StreamsWatch {
    const scoped: StreamsStore = {
      ...streams,
      mode: async () => mode,
      candidates: async (filter, tx) => (await streams.candidates(filter, tx)).filter((c) => scope.videos.has(c.videoId)),
      channels: async (filter, tx) => (await streams.channels(filter, tx)).filter((c) => scope.channels.has(c.channelId)),
      pushDue: async (query) => (await streams.pushDue(query)).filter((id) => scope.channels.has(id)),
    };
    const w = streamsWatchOf(deps, {
      streams: scoped,
      cfg: { ...sourcesDepsOf(deps).cfg, channelSearches: true, wideSearchesPerDay: 0, ...cfg },
      events: { events: async () => events },
      clock: { now: () => now },
      alarm: { raise: (a) => void alarms.push(a) },
      ...extra,
    });
    if (!w) throw new Error('no watch');
    watches.push(w);
    return w;
  }
  async function tick(w: StreamsWatch) {
    const r = await w.tick();
    expect(r.ran).toBe(true);
    return r;
  }

  async function clean(): Promise<void> {
    const ids = [...allVideos];
    if (ids.length) await payload.delete({ collection: 'stream-sources' as never, where: { videoId: { in: ids } }, overrideAccess: true });
    if (ids.length) await payload.delete({ collection: 'stream-candidates' as never, where: { videoId: { in: ids } }, overrideAccess: true });
    await payload.delete({ collection: 'stream-channels' as never, where: { channelId: { like: `UC${R}` } }, overrideAccess: true });
    const quotaDays = [...days];
    if (quotaDays.length) await payload.delete({ collection: 'live-quota', where: { day: { in: quotaDays } }, overrideAccess: true });
  }

  beforeAll(async () => {
    fake = (await startFakeYoutube({ port: 0 })) as Fake;
    deps = testDeps({ log: { info: (...a: unknown[]) => void logs.push(a), warn: (...a: unknown[]) => void logs.push(a), error: (...a: unknown[]) => void logs.push(a) } }, { T2F_YOUTUBE_BASE_URL: fake.url });
    payload = await payloadOf(deps)();
    live = liveOf(deps);
    streams = createPayloadStreamsStore({ payload: payloadOf(deps), clock: { now: () => now } });
    for (let n = 0; n < 12; n++) for (let d = -1; d < 40; d++) days.add(new Date(dayStart(n) + d * DAY - 8 * HOUR).toISOString().slice(0, 10));
  });

  beforeEach(async () => {
    scope.channels.clear();
    scope.videos.clear();
    mode = 'review';
    await control('reset', {});
  });

  afterEach(async () => {
    for (const w of watches.splice(0)) await w.release();
  });

  afterAll(async () => {
    if (payload) await clean();
    await fake?.close();
  });

  it('the watch exists only with a YouTube source (container path)', () => {
    expect(streamsWatchOf(testDeps({}, { T2F_YOUTUBE_BASE_URL: undefined }))).toBeUndefined();
  });

  it('AC-26: 6 h outside → 1 read; −6 h … +1 h → 7 reads; a new video → candidate `playlist`', async () => {
    const M = dayStart(0) + 12 * HOUR;
    now = M - 12 * HOUR;
    const W = chid(1);
    events.push({ eventId: `evt_${R}_1`, zoneId: `Z${R}1`, moment: M, nonMidnight: false, hidden: false });
    await control('channels', { channels: [{ id: W, videos: [] }] });
    await seedChannel(W, `Z${R}1`);
    const w = watch();
    for (let h = 12; h > 6; h--) {
      now = M - h * HOUR;
      await tick(w);
    }
    expect(await count(PATH.playlist)).toBe(1);
    const V = vid(1);
    useVideos(V);
    for (let h = 6; h >= 0; h--) {
      now = M - h * HOUR;
      if (h === 0) {
        await control('videos', { videos: [{ id: V, state: 'upcoming' }] });
        await control('channels', { channels: [{ id: W, videos: [V] }] });
      }
      await tick(w);
    }
    expect(await count(PATH.playlist)).toBe(8);
    now = M + HOUR;
    await tick(w);
    expect(await count(PATH.playlist)).toBe(8);
    const c = await candidate(V);
    expect(c?.foundBy).toEqual(['playlist']);
    expect(c?.state).toBe('new');
  });

  it('AC-27: +31 d → 1 channels.list; the channel deleted → off with a journal row of the system', async () => {
    now = dayStart(1);
    const W = chid(2);
    await control('channels', { channels: [{ id: W, videos: [] }] });
    await seedChannel(W, `Z${R}2`, { uploadsFetchedAt: now - 31 * DAY, lastPlaylistAt: now });
    const w = watch();
    await tick(w);
    expect(await count(PATH.channels)).toBe(1);
    expect(await count(PATH.playlist)).toBe(0);
    expect((await channel(W))?.uploadsFetchedAt).toBe(now);

    await control('channels', { channels: [{ id: W, deleted: true }] });
    now += 31 * DAY;
    const before = Number(((await payload.find({ collection: 'audit-log', sort: '-id', limit: 1, overrideAccess: true, depth: 0 })).docs[0] as Row | undefined)?.id ?? 0);
    await tick(w);
    expect(await count(PATH.channels)).toBe(2);
    expect(await count(PATH.playlist)).toBe(0);
    expect((await channel(W))?.state).toBe('off');
    const rows = (
      await payload.find({
        collection: 'audit-log',
        where: { and: [{ id: { greater_than: before } }, { action: { equals: 'streams.channel' } }] },
        pagination: false,
        overrideAccess: true,
        depth: 0,
      })
    ).docs as unknown as Row[];
    const mine = rows.filter((r) => (r.target as { ref?: string } | undefined)?.ref === W);
    expect(mine).toHaveLength(1);
    expect((mine[0]?.actor as { kind?: string }).kind).toBe('system');
  });

  it('AC-28: a search with 2 ids → 1 call, 2 candidates `search`; a proposed candidate of the event → no search', async () => {
    now = dayStart(2);
    const W = chid(3);
    const W2 = chid(4);
    const [A, B, P] = [vid(3), vid(4), vid(5)];
    useVideos(A, B);
    events.push(
      { eventId: `evt_${R}_3`, zoneId: `Z${R}3`, moment: now + 6 * HOUR, nonMidnight: false, hidden: false },
      { eventId: `evt_${R}_4`, zoneId: `Z${R}4`, moment: now + 6 * HOUR, nonMidnight: false, hidden: false },
    );
    await control('videos', { videos: [{ id: A, state: 'upcoming' }, { id: B, state: 'upcoming' }] });
    await control('channels', { channels: [{ id: W, videos: [] }, { id: W2, videos: [] }] });
    await control('search', { channelId: W, ids: [A, B] });
    await control('search', { channelId: W2, ids: [A] });
    await seedChannel(W, `Z${R}3`, { lastPlaylistAt: now, priority: 1 });
    await seedChannel(W2, `Z${R}4`, { lastPlaylistAt: now, priority: 1 });
    await seedCandidate({ videoId: P, state: 'proposed', eventId: `evt_${R}_4`, checkedAt: now });
    const w = watch();
    await tick(w);
    expect(await count(PATH.search)).toBe(1);
    for (const id of [A, B]) expect((await candidate(id))?.foundBy).toEqual(['search']);
    now += 30 * MIN;
    await tick(w);
    expect(await count(PATH.search)).toBe(1);
  });

  it('AC-30: quotaExceeded → zero calls until 08:00 UTC, the candidates unchanged', async () => {
    now = dayStart(3);
    const W = chid(5);
    const C = vid(6);
    await control('channels', { channels: [{ id: W, videos: [] }] });
    await seedChannel(W, `Z${R}5`);
    await seedCandidate({ videoId: C, state: 'proposed', checkedAt: now });
    const before = await candidate(C);
    await control('quota', { bucket: 'playlists', exceeded: true });
    const w = watch();
    await tick(w);
    const first = await counts();
    expect(first[PATH.playlist]).toBe(1);
    for (const h of [1, 6, 12, 19]) {
      now = dayStart(3) + h * HOUR - MIN;
      await tick(w);
    }
    expect(await counts()).toEqual(first);
    expect(await candidate(C)).toEqual(before);
    await control('quota', { bucket: 'playlists', exceeded: false });
    now = dayStart(3) + 20 * HOUR; // 08:00 UTC of the next day
    await tick(w);
    expect(await count(PATH.playlist)).toBe(2);
    expect(await candidate(C)).toEqual(before);
  });

  it('AC-13: the fake down → the candidate stays unchecked; back → checked on the next pass', async () => {
    now = dayStart(4);
    const V = vid(7);
    await control('videos', { videos: [{ id: V, state: 'upcoming' }] });
    await seedCandidate({ videoId: V, state: 'new' });
    await control('down', { on: true });
    const w = watch();
    await tick(w);
    expect((await candidate(V))?.checkedAt).toBeNull();
    expect((await candidate(V))?.state).toBe('new');
    await control('down', { on: false });
    now += MIN;
    await tick(w);
    expect((await candidate(V))?.checkedAt).toBe(now);
    expect((await candidate(V))?.state).toBe('new');
  });

  it('SPEC-21b: «стоп» reads nothing, «ручний» finds and offers, «авто» publishes the New Year stream first and the webcam behind it; undo stays undone', async () => {
    now = dayStart(6);
    const [TV, CAM] = [chid(8), chid(9)];
    const [NY, NEWS, WEB] = [vid(10), vid(11), vid(12)];
    useVideos(NY, NEWS, WEB);
    const eventId = `evt_${R}_8`;
    const moment = now + 2 * HOUR;
    events.push({ eventId, zoneId: `Z${R}8`, moment, nonMidnight: false, hidden: false });
    const year = new Date(moment).getUTCFullYear();
    await control('videos', {
      videos: [
        { id: NY, state: 'upcoming', title: `New Year ${year} fireworks LIVE`, scheduledStartTime: new Date(moment - HOUR).toISOString() },
        { id: NEWS, state: 'upcoming', title: 'Evening news', scheduledStartTime: new Date(moment - HOUR).toISOString() },
        { id: WEB, state: 'live', title: 'Harbour camera 24/7' },
      ],
    });
    await control('channels', { channels: [{ id: TV, videos: [NY, NEWS] }, { id: CAM, videos: [WEB] }] });
    await seedChannel(CAM, `Z${R}8`, { kind: 'webcam', priority: 2, eventIds: [eventId], titleMatch: 'Harbour' });
    await seedChannel(TV, `Z${R}8`, { priority: 1, eventIds: [eventId] });
    const w = watch();

    mode = 'off';
    await tick(w);
    expect([await count(PATH.playlist), await count(PATH.search)]).toEqual([0, 0]);

    mode = 'review';
    await tick(w);
    // Nobody publishes here by itself: the New Year stream of a channel of ours is offered to the owner, the rest only waits.
    expect(await candidate(NY)).toMatchObject({ state: 'proposed', eventId, autoPublished: false, sourceId: null });
    for (const id of [NEWS, WEB]) expect((await candidate(id))?.state).toBe('new');

    mode = 'auto';
    now += MIN;
    expect((await tick(w)).published).toBe(2);
    const orders = async () => new Map((await live.store.sources({ eventIds: [eventId] })).map((x) => [x.videoId, x.order]));
    expect(await orders()).toEqual(new Map([[NY, 0], [WEB, RESERVE_ORDER]]));
    expect(await candidate(NY)).toMatchObject({ state: 'approved', autoPublished: true, eventId });
    expect((await candidate(NEWS))?.state).toBe('new');

    const owner = { kind: 'owner' as const, id: 'owner-1', label: 'owner' };
    expect((await undoApproval({ ...sourcesDepsOf(deps), clock: { now: () => now } }, { videoId: NY, actor: owner })).ok).toBe(true);
    expect([...(await orders()).keys()]).toEqual([WEB]);
    now += MIN;
    expect((await tick(w)).published).toBe(0);
    expect(await candidate(NY)).toMatchObject({ state: 'proposed', autoPublished: false, sourceId: null });
  });

  it('SPEC-21b: a running stream nobody announced is found by one search right before midnight and published', async () => {
    now = dayStart(7);
    const TV = chid(10);
    const V = vid(13);
    useVideos(V);
    const eventId = `evt_${R}_9`;
    const moment = now + 30 * MIN;
    events.push({ eventId, zoneId: `Z${R}9`, moment, nonMidnight: false, hidden: false });
    await control('videos', { videos: [{ id: V, state: 'live', title: `New Year ${new Date(moment).getUTCFullYear()}` }] });
    await control('channels', { channels: [{ id: TV, videos: [] }] });
    await control('search', { channelId: TV, ids: [V], live: true });
    await seedChannel(TV, `Z${R}9`, { priority: 2, eventIds: [eventId] });
    mode = 'auto';
    const w = watch();
    // The uploads page has not shown it yet: the first read is empty, the search finds it, the video names its channel.
    now -= MIN;
    await seedChannel(TV, `Z${R}9`, { priority: 2, eventIds: [eventId], lastPlaylistAt: now });
    now += MIN;
    await control('channels', { channels: [{ id: TV, videos: [V] }] });
    expect(await tick(w)).toMatchObject({ searches: 1, published: 1 });
    now += MIN;
    expect(await tick(w)).toMatchObject({ searches: 0, published: 0 });
    expect((await candidate(V))?.foundBy).toEqual(['search']);
  });

  it('SPEC-21b: the world-wide search — TV of the list goes on air, a stranger and a small local wait and are offered when it is gone, a slot is never asked twice', async () => {
    const moment = dayStart(8) + 6 * HOUR;
    now = moment - 21 * MIN;
    const eventId = `evt_${R}_sn`;
    events.push({ eventId, zoneId: `Z${R}sn`, moment, nonMidnight: false, hidden: false, country: 'SN', main: true });
    const year = new Date(moment).getUTCFullYear();
    const [STRANGER, LOCAL, TV] = [chid(20), chid(21), chid(22)];
    const [S, L, T, OLD, NEWS, ELSE] = [vid(20), vid(21), vid(22), vid(23), vid(24), vid(25)];
    useVideos(S, L, T, OLD, NEWS, ELSE);
    useChannels(STRANGER);
    const title = `Nouvel An ${year} EN DIRECT Sénégal`;
    const from = (h: number) => new Date(moment - h * HOUR).toISOString();
    await control('videos', {
      videos: [
        { id: S, state: 'live', title: `${title} & place de l'Indépendance`, actualStartTime: from(1) },
        { id: L, state: 'live', title, actualStartTime: from(1) },
        { id: T, state: 'live', title, actualStartTime: from(1) },
        { id: OLD, state: 'live', title, actualStartTime: from(30) },
        { id: NEWS, state: 'live', title: 'Journal télévisé Sénégal', actualStartTime: from(1) },
        { id: ELSE, state: 'live', title: `New Year ${year} LIVE Japan`, actualStartTime: from(1) },
      ],
    });
    await control('channels', { channels: [{ id: STRANGER, videos: [S, OLD, NEWS, ELSE] }, { id: LOCAL, videos: [L] }, { id: TV, videos: [T] }] });
    await control('search', { free: true, ids: [S, L, T, OLD, NEWS, ELSE] });
    await seedChannel(LOCAL, `Z${R}sn`, { kind: 'irl', priority: 4, eventIds: [eventId] });
    await seedChannel(TV, `Z${R}sn`, { kind: 'tv', priority: 4, eventIds: [eventId] });
    mode = 'auto';
    const on = { channelSearches: false, wideSearchesPerDay: 95, wideMaxPerMidnight: 1 };
    const w = watch(on);
    expect(await tick(w)).toMatchObject({ searches: 0 });
    now = moment - 20 * MIN;
    expect(await tick(w)).toMatchObject({ searches: 1, published: 1 });
    const call = ((await (await fetch(`${fake.url}/_control/calls`)).json()) as { calls: { path: string; params: Record<string, string> }[] }).calls.filter((c) => c.path === PATH.search);
    expect(call).toHaveLength(1);
    expect(call[0]?.params).toMatchObject({ q: `nouvel an ${year} en direct Sénégal`, eventType: 'live', type: 'video', regionCode: 'SN', relevanceLanguage: 'fr' });
    // The city has its main stream: nobody is asked about the other two, and they are not lost.
    for (const id of [S, L]) expect(await candidate(id)).toMatchObject({ state: 'new', foundBy: ['search'], sourceId: null });
    expect(await candidate(T)).toMatchObject({ state: 'approved', autoPublished: true, eventId });
    for (const id of [OLD, NEWS, ELSE]) expect(await candidate(id)).toBeUndefined();
    const chain = () => live.store.sources({ eventIds: [eventId] });
    expect((await chain()).map((s) => [s.videoId, s.order])).toEqual([[T, PUSH_ONLY_ORDER]]);

    // A restart asks the slot no more, and no later pass of the autopilot publishes what waits.
    await w.release();
    const again = watch(on);
    for (let i = 0; i < 4; i++) {
      now += MIN;
      expect(await tick(again)).toMatchObject({ searches: 0, published: 0 });
    }
    expect(await count(PATH.search)).toBe(1);
    for (const id of [S, L]) expect((await candidate(id))?.state).toBe('new');
    // Even asked directly, the autopilot's approval refuses both.
    for (const videoId of [S, L]) {
      expect(await approveCandidate({ ...sourcesDepsOf(deps), clock: { now: () => now }, streams: { ...streams, mode: async () => mode } }, { videoId, eventId, actor: { kind: 'system', id: 'live-sources', label: 'live-sources' }, auto: true })).toMatchObject({ ok: false });
    }
    expect(await chain()).toHaveLength(1);
    // The stream dies: both are offered.
    const [first] = await chain();
    await live.store.inTransaction(null, (tx) => live.store.editSource(tx, first!.sourceId, { dead: true, deadReason: 'ended' }));
    now += MIN;
    await tick(again);
    for (const id of [S, L]) expect(await candidate(id)).toMatchObject({ state: 'proposed', eventId });
  });

  it('SPEC-21b: cities of one country — the city is stored and shown, a listed celebration takes the place of a stranger, who waits again', async () => {
    const moment = dayStart(10) + 6 * HOUR;
    now = moment - 30 * MIN;
    const eventId = `evt_${R}_es`;
    events.push({ eventId, zoneId: `Z${R}es`, moment, nonMidnight: false, hidden: false, country: 'ES', main: true });
    const year = new Date(moment).getUTCFullYear();
    const [BCN, SAME, OFFICIAL] = [vid(40), vid(41), vid(42)];
    useVideos(BCN, SAME, OFFICIAL);
    useChannels(chid(40), chid(41));
    const title = `Año Nuevo ${year} Barcelona España EN VIVO`;
    const actualStartTime = new Date(moment - HOUR).toISOString();
    await control('videos', { videos: [BCN, SAME, OFFICIAL].map((id, i) => ({ id, state: 'live', title, actualStartTime, viewers: 10 - i })) });
    await control('channels', { channels: [{ id: chid(40), videos: [BCN] }, { id: chid(41), videos: [SAME] }, { id: chid(42), videos: [OFFICIAL] }] });
    await seedChannel(chid(42), `Z${R}es`, { kind: 'official', priority: 4, name: 'betevé', eventIds: [eventId], lastPlaylistAt: now });
    const facts = { liveBroadcastContent: 'live' as const, embeddable: true, privacyStatus: 'public', ytFetchedAt: now, checkedAt: now, foundBy: ['search' as const], stateChangedBy: 'system:live-sources', title, startedAt: moment - HOUR };
    const city = { key: 'es:barcelona', name: { uk: 'Барселона', en: 'Barcelona', es: 'Barcelona', fr: 'Barcelone' } };
    const auto = (c: Parameters<typeof seedCandidate>[0]) => seedCandidate(c, now, 'system:live-sources');
    await auto({ videoId: BCN, state: 'new', channelId: chid(40), ...facts, viewers: 10 });
    await auto({ videoId: SAME, state: 'new', channelId: chid(41), ...facts, viewers: 9 });
    mode = 'auto';
    const w = watch({ channelSearches: false });
    await tick(w);
    for (const id of [BCN, SAME]) expect(await candidate(id)).toMatchObject({ state: 'proposed', eventId, city });
    // The owner's one tap puts a stranger on air under the name of the city.
    const at = { ...sourcesDepsOf(deps), clock: { now: () => now }, events: { events: async () => events }, streams: { ...streams, mode: async () => mode } };
    expect((await approveCandidate(at, { videoId: BCN, eventId, actor: { kind: 'owner', id: 'owner-1', label: 'owner' } })).ok).toBe(true);
    const shown = async () => (await live.store.sources({ eventIds: [eventId] })).map((s) => [s.videoId, s.city?.key, s.name]);
    expect(await shown()).toEqual([[BCN, 'es:barcelona', 'Барселона']]);
    now += MIN;
    await tick(w);
    expect((await candidate(SAME))?.state).toBe('new');
    // The city channel starts its own show.
    await auto({ videoId: OFFICIAL, state: 'new', channelId: chid(42), ...facts, viewers: 1 });
    now += MIN;
    expect(await tick(w)).toMatchObject({ published: 1 });
    expect(await shown()).toEqual([[OFFICIAL, 'es:barcelona', 'Барселона · betevé']]);
    expect(await candidate(BCN)).toMatchObject({ sourceId: null });
    expect(['new', 'proposed']).toContain((await candidate(BCN))?.state);
  });

  it('SPEC-21b: push subscriptions — the soonest place first, stored over a restart, renewed inside the lease, a refusal retried', async () => {
    now = dayStart(9);
    const [SOON, LATER] = [`Z${R}s`, `Z${R}l`];
    events.push(
      { eventId: `evt_${R}_l`, zoneId: LATER, moment: now + 40 * HOUR, nonMidnight: false, hidden: false },
      { eventId: `evt_${R}_s`, zoneId: SOON, moment: now + 20 * HOUR, nonMidnight: false, hidden: false },
    );
    const soon = Array.from({ length: 6 }, (_, i) => chid(100 + i));
    const later = Array.from({ length: 6 }, (_, i) => chid(50 + i));
    for (const id of later) await seedChannel(id, LATER, { priority: 4 });
    for (const id of soon) await seedChannel(id, SOON, { priority: 4 });
    // The channels of the other tests stand aside.
    await streams.markPushAsked(Array.from({ length: 50 }, (_, i) => chid(i)), now + 100 * DAY);
    const asked: string[] = [];
    let refuse = '';
    const push = { subscribe: async (id: string) => (id === refuse ? false : (asked.push(id), true)) };
    const cfg = { pushPerPass: 8, pushAtOnce: 4 };
    refuse = soon[0]!;
    let w = watch(cfg, push);
    expect(await tick(w)).toMatchObject({ subscribed: 7, playlists: 0, refreshed: 0 });
    expect(asked.slice(0, 5).sort()).toEqual(soon.slice(1));
    await w.release();
    w = watch(cfg, push);
    now += MIN;
    expect((await tick(w)).subscribed).toBe(4);
    expect(new Set(asked).size).toBe(11);
    now += MIN;
    expect((await tick(w)).subscribed).toBe(0);
    refuse = '';
    now += sourcesDepsOf(deps).cfg.pushRetryMs;
    expect((await tick(w)).subscribed).toBe(1);
    expect(asked[11]).toBe(soon[0]);
    now = dayStart(9) + sourcesDepsOf(deps).cfg.pushRenewMs + MIN;
    expect((await tick(w)).subscribed).toBe(8);
  });

  it('AC-3: a video of a blacklisted channel via playlist and via search → rejected / blacklisted', async () => {
    now = dayStart(5);
    const BL = chid(6);
    const W = chid(7);
    const [X, Y] = [vid(8), vid(9)];
    useVideos(X, Y);
    events.push({ eventId: `evt_${R}_7`, zoneId: `Z${R}7`, moment: now + 6 * HOUR, nonMidnight: false, hidden: false });
    await control('videos', { videos: [{ id: X, state: 'upcoming' }, { id: Y, state: 'upcoming' }] });
    await control('channels', { channels: [{ id: BL, videos: [X, Y] }, { id: W, videos: [X] }] });
    await control('search', { channelId: W, ids: [Y] });
    await seedChannel(BL, `Z${R}7`, { state: 'off', blacklisted: true, blacklistReason: 'spam', blacklistSource: 'admin' });
    await seedChannel(W, `Z${R}7`, { priority: 1 });
    const w = watch();
    await tick(w);
    expect(await count(PATH.search)).toBe(1);
    const x = await candidate(X);
    const y = await candidate(Y);
    expect([x?.state, x?.reason, x?.foundBy]).toEqual(['rejected', 'blacklisted', ['playlist']]);
    expect([y?.state, y?.reason, y?.foundBy]).toEqual(['rejected', 'blacklisted', ['search']]);
  });

  it('AC-46: +31 d → no YouTube field older than 30 d; a rejected candidate archived with our fields only', async () => {
    const T = dayStart(6);
    now = T;
    const [N, Pr, Rj] = [vid(10), vid(11), vid(12)];
    const fields = { channelId: chid(8), liveBroadcastContent: 'upcoming', scheduledStartTime: T + DAY, embeddable: true, privacyStatus: 'public', ytFetchedAt: T, checkedAt: T };
    await seedCandidate({ videoId: N, state: 'new', ...fields });
    await seedCandidate({ videoId: Pr, state: 'proposed', ...fields });
    await seedCandidate({ videoId: Rj, state: 'rejected', reason: 'not-live', ...fields });
    await control('videos', { videos: [{ id: N, state: 'upcoming' }] });
    now = T + 31 * DAY;
    const w = watch();
    const r = await tick(w);
    expect(r.retention).toEqual({ refreshed: 1, stripped: 1, archived: 1 });
    const all = await streams.candidates({ videoIds: [N, Pr, Rj] });
    expect(all.filter((c) => c.ytFetchedAt != null && now - c.ytFetchedAt > 30 * DAY)).toEqual([]);
    expect((await candidate(N))?.ytFetchedAt).toBe(now);
    const pr = await candidate(Pr);
    expect([pr?.state, pr?.ytFetchedAt, pr?.liveBroadcastContent]).toEqual(['proposed', null, null]);
    const rj = await candidate(Rj);
    expect(rj).toMatchObject({
      videoId: Rj,
      channelId: chid(8),
      foundBy: ['owner'],
      state: 'archive',
      reason: 'not-live',
      stateChangedAt: T,
      liveBroadcastContent: null,
      scheduledStartTime: null,
      embeddable: null,
      privacyStatus: null,
      ytFetchedAt: null,
    });
  });

  it('NFR-6: no videoId or channelId in any alarm or log line', () => {
    const text = JSON.stringify([alarms, logs]);
    for (const id of [...allVideos, ...[1, 2, 3, 4, 5, 6, 7, 8].map(chid)]) expect(text.includes(id)).toBe(false);
  });
});

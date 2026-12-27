/**
 * The sources watch (SPEC-21a [П-4]), ring 3: one pass every `watchPassMs` under the `live-sources` lease — only the
 * lease holder works, and a pass never overlaps the previous one.
 *
 * A pass, in queue order of the quota classes:
 * 1. retries the candidates left unchecked (AC-13, class `candidates`);
 * 2. refreshes the uploads playlist of the watched channels that need it (`refreshDue`, AC-27): one `channels.list`
 *    per batch (class `playlists`); a channel YouTube no longer returns goes `off` with one journal row (actor system);
 * 3. reads the first uploads page of every watched channel whose read is due ([А4], AC-26, class `playlists`); new
 *    ids become candidates of origin `playlist` (AC-11, AC-3); a playlist `not-found` → one `channels.list` (AC-27);
 * 4. around midnight the world-wide searches that are due (SPEC-21b, `live/wideSearch.ts`). The searches per channel of
 *    SPEC-21a (AC-28, AC-29) and for a running stream run only with `channelSearches` (off: the push says the same);
 * 5. a fresh look at the waiting New Year candidates, and the ones that need a yes (unknown and small local channels, several
 *    places of one country) get their likeliest event and wait as `proposed`;
 * 6. in the mode `auto` the autopilot publishes what passes every rule of `domain/live/autopilot.ts` (SPEC-21b);
 * 7. a page of push subscriptions (SPEC-21b): all channels, the push-only ones (priority 4) too, which no other step reads;
 * 8. every `RETENTION_RUN_MS` the candidate retention (AC-46): refresh, strip, archive (journal actor system).
 *
 * In the mode `off` steps 3 … 7 do not run: nothing is searched, read, published or subscribed.
 *
 * Every call goes through `countedCall`: allowed and charged before the request (AC-25); `quotaExceeded` stops that
 * bucket until the quota-day boundary (AC-30) — the queue is never touched by it. Logs and alarms carry codes and
 * counts only.
 */
import { isFacebookId, PUSH_ONLY_PRIORITY, VIDEO_ID_PATTERN, type StreamsMode } from '@time2fest/contracts';
import type { Actor } from '../audit/ports';
import { isCelebration, isReserve, orderIn, transition } from '../domain/live/candidates';
import { autoEvent, autopilotMayTouch, isNewYearTitle, isTrusted, needsLook, seasonYearsOf, suggestEvent, WEBCAM_KIND, worthRecheck } from '../domain/live/autopilot';
import { liveSearchDue, playlistDue, refreshDue, searchDue, type ZoneMoment } from '../domain/live/channels';
import type { City } from '../domain/live/cities';
import { UNKNOWN_ORDER } from '../domain/live/config';
import type { LiveEvent } from '../domain/live/moment';
import { groupOf, placeFor, type PlacedSource } from '../domain/live/placeLimits';
import { bestWaiting, certaintyOf } from '../domain/live/rank';
import type { YoutubeVideoState } from '../domain/live/status';
import type { LiveLease, SearchSource, StoredCandidate, StoredStreamChannel } from './ports';
import { CLEARED_CANDIDATE_FIELDS, RETENTION_RUN_MS, runCandidateRetention, type Refreshed } from './retention';
import { journalCandidate } from './candidateJournal';
import { videoFields } from './candidateFields';
import { countedCall } from './quotaCall';
import { addCandidates, approveCandidate, cityOf, journalChannel, placeContext, placesAt, recheckCandidates, retryUnchecked, stepBackCandidates, suggestCandidates, tierOf, type SourcesDeps } from './sources';
import { aheadOf, createWideSearch } from './wideSearch';

export const LIVE_SOURCES_LEASE = 'live-sources';
/** The watch actor of journal rows and `stateChangedBy` (as the sources services' own server actor). */
const SYSTEM: Actor = Object.freeze({ kind: 'system', id: 'live-sources', label: 'live-sources' });
const BY = `${SYSTEM.kind}:${SYSTEM.id}`;
const LIVE_QUEUE = ['proposed', 'approved', 'active'] as const;

export interface WatchDeps extends SourcesDeps {
  lease: LiveLease;
  youtube?: SourcesDeps['youtube'] & SearchSource;
  /** Asks YouTube to notify us about a channel (SPEC-21b); absent outside the real YouTube. */
  subscribe?: (channelId: string) => Promise<boolean>;
}

export interface WatchReport {
  /** False when another instance holds the lease, a pass was still running, or no YouTube source is wired. */
  ran: boolean;
  retried: number;
  refreshed: number;
  off: number;
  playlists: number;
  searches: number;
  added: number;
  /** Candidates looked at again and videos published by the autopilot (SPEC-21b). */
  rechecked: number;
  published: number;
  /** Candidates put into the queue of verdicts, and push subscriptions asked (SPEC-21b). */
  proposed: number;
  subscribed: number;
  retention?: { refreshed: number; stripped: number; archived: number };
}

export interface StreamsWatch {
  tick(): Promise<WatchReport>;
  /** Lets the lease go (graceful stop). */
  release(): Promise<void>;
}

const idle = (): WatchReport => ({ ran: false, retried: 0, refreshed: 0, off: 0, playlists: 0, searches: 0, added: 0, rechecked: 0, published: 0, proposed: 0, subscribed: 0 });

/** The candidate fields of a fresh `videos.list` answer (as the cheap check writes them). */
function youtubeFields(v: YoutubeVideoState, at: number): Partial<StoredCandidate> {
  return { ...(v.channelId ? { channelId: v.channelId } : {}), ...videoFields(v, at) };
}

export function createStreamsWatch(deps: WatchDeps): StreamsWatch {
  const { cfg } = deps;
  const ahead = aheadOf(cfg);
  const wide = createWideSearch(deps);
  let running = false;
  let lastRetentionAt: number | null = null;
  let lastRecheckAt: number | null = null;
  /** Lease term: four passes, so one slow pass does not hand the lease over. */
  const leaseTtl = 4 * cfg.watchPassMs;

  /** `channels.list` of `due` in batches; found → new uploads id, gone → `off` + journal row. Returns [refreshed, off]. */
  async function refreshChannels(yt: NonNullable<WatchDeps['youtube']>, due: StoredStreamChannel[]): Promise<[number, number]> {
    let refreshed = 0;
    let off = 0;
    for (let i = 0; i < due.length; i += cfg.batchSize) {
      const batch = due.slice(i, i + cfg.batchSize);
      const result = await countedCall(deps, 'playlists', () => yt.channels(batch.map((c) => c.channelId)));
      if (!result.ok) continue;
      const at = deps.clock.now();
      const found = new Map(result.value.channels.map((c) => [c.id, c.uploadsPlaylistId]));
      await deps.live.inTransaction(null, async (tx) => {
        for (const c of batch) {
          const [have] = await deps.streams.channels({ channelIds: [c.channelId] }, tx);
          if (!have || have.state !== 'watched') continue;
          const uploads = found.get(c.channelId);
          if (uploads) {
            await deps.streams.saveChannel(tx, { channelId: c.channelId, uploadsPlaylistId: uploads, uploadsFetchedAt: at });
            Object.assign(c, { uploadsPlaylistId: uploads, uploadsFetchedAt: at });
            refreshed += 1;
          } else {
            const next: StoredStreamChannel = { ...have, state: 'off' };
            await deps.streams.saveChannel(tx, { channelId: c.channelId, state: 'off' });
            await journalChannel(deps, tx, SYSTEM, have, next);
            c.state = 'off';
            off += 1;
          }
        }
      });
    }
    return [refreshed, off];
  }

  async function addFound(videoIds: readonly string[], origin: 'playlist' | 'search'): Promise<number> {
    const ids = [...new Set(videoIds.filter((id) => VIDEO_ID_PATTERN.test(id)))];
    if (ids.length === 0) return 0;
    const result = await addCandidates(deps, { videoIds: ids, origin, actor: SYSTEM });
    return result.ok ? result.value.filter((o) => o.created).length : 0;
  }

  /** AC-46: refresh / strip / archive, writes in one transaction. */
  async function retention(yt: NonNullable<WatchDeps['youtube']>, now: number): Promise<NonNullable<WatchReport['retention']>> {
    const all = await deps.streams.candidates();
    const plan = await runCandidateRetention(
      all.map((c) => ({ videoId: c.videoId, state: c.state, ytFetchedAt: c.ytFetchedAt, stateChangedAt: c.stateChangedAt ?? now })),
      now,
      cfg,
      async (ids): Promise<Refreshed> => {
        const answers = new Map<string, YoutubeVideoState | undefined>();
        for (let i = 0; i < ids.length; i += cfg.batchSize) {
          const batch = ids.slice(i, i + cfg.batchSize);
          const result = await countedCall(deps, 'candidates', () => yt.list(batch));
          if (!result.ok) continue;
          const byId = new Map(result.value.items.map((v) => [v.videoId, v]));
          for (const id of batch) answers.set(id, byId.get(id));
        }
        return answers;
      },
    );
    const at = deps.clock.now();
    const archive = new Set(plan.archive);
    await deps.live.inTransaction(null, async (tx) => {
      for (const [videoId, v] of plan.refreshed) await deps.streams.saveCandidate(tx, { videoId, ...youtubeFields(v, at) }, BY, at);
      for (const videoId of plan.strip) {
        if (!archive.has(videoId)) await deps.streams.saveCandidate(tx, { videoId, ...CLEARED_CANDIDATE_FIELDS }, BY, at);
      }
      for (const videoId of plan.archive) {
        const [have] = await deps.streams.candidates({ videoIds: [videoId] }, tx);
        if (!have || !transition(have.state, 'archive', 'server').ok) continue;
        // The decision time and author stay (AC-46): the archive is recorded by the journal row.
        await deps.streams.saveCandidate(tx, { videoId, state: 'archive', ...CLEARED_CANDIDATE_FIELDS }, have.stateChangedBy ?? BY, have.stateChangedAt ?? at);
        await journalCandidate(deps.journal, tx, { actor: SYSTEM, at, before: have, after: { ...have, state: 'archive' }, revertOf: null });
      }
    });
    return { refreshed: plan.refreshed.size, stripped: plan.strip.filter((id) => !archive.has(id)).length, archived: plan.archive.length };
  }

  /** The waiting candidates and the channels that show them (a few of the thousands we follow). */
  async function waitingNow(): Promise<{ waiting: StoredCandidate[]; byId: Map<string, StoredStreamChannel> }> {
    // A Facebook live is the owner's alone: no check, no rank, no autopilot.
    const waiting = (await deps.streams.candidates({ states: ['new', 'proposed'] })).filter((c) => !isFacebookId(c.videoId));
    const ids = [...new Set(waiting.map((c) => c.channelId).filter((id): id is string => id !== null))];
    const rows = ids.length ? await deps.streams.channels({ channelIds: ids }) : [];
    return { waiting, byId: new Map(rows.map((c) => [c.channelId, c])) };
  }

  /** SPEC-21b: fresh fields for the waiting New Year videos whose midnight is close, the longest unseen first. */
  async function recheck(events: readonly LiveEvent[]): Promise<number> {
    const now = deps.clock.now();
    if (lastRecheckAt !== null && now >= lastRecheckAt && now - lastRecheckAt < cfg.recheckPassMs) return 0;
    lastRecheckAt = now;
    const years = seasonYearsOf(events);
    const { waiting, byId } = await waitingNow();
    const due = waiting.filter((c) => {
      const channel = c.channelId ? byId.get(c.channelId) : undefined;
      const moments = events.filter((e) => e.eventId === c.eventId || channel?.zones.includes(e.zoneId) || channel?.eventIds?.includes(e.eventId)).map((e) => e.moment);
      return worthRecheck(c, moments, now, cfg, years);
    });
    due.sort((a, b) => (a.ytFetchedAt ?? 0) - (b.ytFetchedAt ?? 0));
    return (await recheckCandidates(deps, due.slice(0, cfg.batchSize).map((c) => c.videoId))).length;
  }

  /**
   * SPEC-21b: what no rule may publish but looks right gets its likeliest event and waits for a verdict. Of the strangers
   * of a place only the best few (`rank.ts`) are offered, and only while the place may take one more; the rest stays `new`
   * and is offered when a source dies or is taken off.
   */
  async function propose(events: readonly LiveEvent[], mode: StreamsMode): Promise<number> {
    const now = deps.clock.now();
    const { waiting, byId } = await waitingNow();
    const picks: { candidate: StoredCandidate; eventId: string; city?: City | null }[] = [];
    const pools = new Map<string, StoredCandidate[]>();
    const add = (eventId: string, c: StoredCandidate) => pools.set(eventId, [...(pools.get(eventId) ?? []), c]);
    for (const c of waiting) {
      const channel = (c.channelId ? byId.get(c.channelId) : undefined) ?? null;
      // News of a TV channel waits among the strangers: only the best few of a place are worth a look.
      const known = channel !== null && isTrusted(channel) && !needsLook(c.title, channel);
      if (!known && c.state === 'proposed' && c.eventId !== null) {
        add(c.eventId, c);
        continue;
      }
      if (!autopilotMayTouch(c.stateChangedBy) || c.checkedAt === null || (c.state === 'proposed' && c.eventId !== null)) continue;
      // The autopilot publishes these itself; where it does not work (mode `review`), the owner is asked like about the rest.
      if (mode === 'auto' && channel && autoEvent(c, channel, events, now, cfg, deps.cities)) continue;
      const eventId = suggestEvent(c, channel, events, now, known ? cfg : ahead, deps.cities);
      if (!eventId) continue;
      if (known) picks.push({ candidate: c, eventId, city: cityOf(deps, { ...c, eventId }, channel, events) });
      else add(eventId, c);
    }
    const back: StoredCandidate[] = [];
    if (pools.size) {
      const places = await placesAt(deps, [...new Set([...pools.keys()].flatMap((id) => groupOf(events, id).map((e) => e.eventId)))]);
      const ctx = placeContext(deps, events, places.byHand);
      for (const [eventId, pool] of pools) {
        const group = new Set(groupOf(events, eventId).map((e) => e.eventId));
        const own = places.sources.filter((s) => group.has(s.eventId));
        // Somebody has already looked at these (or the owner put them there): they keep their places.
        const free = (c: StoredCandidate) => c.state === 'new' || (autopilotMayTouch(c.stateChangedBy) && !c.askedAt && !c.review);
        const kept = pool.filter((c) => !free(c));
        const covered = own.some((s) => s.eventId === eventId && isCelebration(s));
        const list = pool.filter(free).map((row) => {
          const channel = (row.channelId ? byId.get(row.channelId) : undefined) ?? null;
          const city = cityOf(deps, { ...row, eventId }, channel, events);
          return { videoId: row.videoId, channelId: row.channelId, city, covered, viewers: row.viewers ?? null, certainty: certaintyOf(row.title, eventId, city), startedAt: row.startedAt ?? null, row };
        });
        const there = new Set([...places.shown.filter((c) => c.eventId === eventId), ...kept].flatMap((c) => c.channelId ?? []));
        const open = list.filter((w) => placeFor({ eventId, city: w.city, order: UNKNOWN_ORDER }, own, ctx).ok);
        const best = new Set(bestWaiting(open, there, cfg.wideWaitingPerEvent - kept.length));
        for (const w of list) {
          if (best.has(w) && (w.row.state === 'new' || w.row.eventId === null)) picks.push({ candidate: w.row, eventId, city: w.city });
          else if (!best.has(w) && w.row.state === 'proposed') back.push(w.row);
        }
      }
    }
    await stepBackCandidates(deps, back);
    return suggestCandidates(deps, picks);
  }

  /**
   * YouTube push subscriptions (SPEC-21b): the next `pushPerPass` channels of the store, a few at once. When they were asked
   * is stored, so a restart asks nobody again. A failure comes back after `pushRetryMs` and stops nothing; a hub that
   * refuses a whole group is left alone until the next pass.
   */
  async function renewPush(events: readonly LiveEvent[]): Promise<number> {
    const { subscribe } = deps;
    if (!subscribe) return 0;
    const now = deps.clock.now();
    const next = new Map<string, number>();
    for (const e of events) if (e.moment >= now) next.set(e.zoneId, Math.min(next.get(e.zoneId) ?? Infinity, e.moment));
    const zoneRank = Object.fromEntries([...next].sort((a, b) => a[1] - b[1]).map(([zoneId], i) => [zoneId, i]));
    const due = await deps.streams.pushDue({ before: now - cfg.pushRenewMs, limit: cfg.pushPerPass, zoneRank });
    let asked = 0;
    for (let i = 0; i < due.length; i += cfg.pushAtOnce) {
      const group = due.slice(i, i + cfg.pushAtOnce);
      const results = await Promise.all(group.map((id) => subscribe(id)));
      const good = group.filter((_, k) => results[k]);
      await deps.streams.markPushAsked(good, now);
      await deps.streams.markPushAsked(group.filter((_, k) => !results[k]), now - cfg.pushRenewMs + cfg.pushRetryMs);
      asked += good.length;
      if (good.length === 0) break;
    }
    return asked;
  }

  /**
   * SPEC-21b, mode `auto`: the likeliest first (channel priority, then the earlier start), only channels of our list. One
   * approval per transaction; a refusal (chain full, the check changed, the mode was switched) leaves the candidate waiting.
   */
  async function autopilot(events: readonly LiveEvent[]): Promise<number> {
    const now = deps.clock.now();
    const years = seasonYearsOf(events);
    const { waiting, byId } = await waitingNow();
    const all = waiting
      .filter((c) => autopilotMayTouch(c.stateChangedBy))
      .flatMap((c) => {
        const channel = c.channelId ? byId.get(c.channelId) : undefined;
        const eventId = channel ? autoEvent(c, channel, events, now, cfg, deps.cities) : null;
        return channel && eventId ? [{ c, channel, eventId, city: cityOf(deps, { ...c, eventId }, channel, events) }] : [];
      })
      // Our list first, a country's own city before the others, then the most watched, the biggest and the earliest.
      .sort(
        (a, b) =>
          a.channel.priority - b.channel.priority ||
          Number(a.city !== null) - Number(b.city !== null) ||
          (b.c.viewers ?? 0) - (a.c.viewers ?? 0) ||
          (b.city?.pop ?? 0) - (a.city?.pop ?? 0) ||
          (a.c.scheduledStartTime ?? now) - (b.c.scheduledStartTime ?? now) ||
          (a.c.videoId < b.c.videoId ? -1 : 1),
      );
    if (all.length === 0) return 0;
    const live = await deps.streams.candidates({ states: ['approved', 'active'] });
    const perChannel = new Map<string, number>();
    const key = (channelId: string | null, eventId: string | null) => `${channelId} ${eventId}`;
    for (const c of live) perChannel.set(key(c.channelId, c.eventId), (perChannel.get(key(c.channelId, c.eventId)) ?? 0) + 1);
    const places = await placesAt(deps, [...new Set(all.flatMap((p) => groupOf(events, p.eventId).map((e) => e.eventId)))]);
    const ctx = placeContext(deps, events, places.byHand);
    let there: PlacedSource[] = places.sources;
    const orderOf = (p: (typeof all)[number]) => orderIn(tierOf(p.channel), []);
    const spot = (p: (typeof all)[number]) => {
      if ((perChannel.get(key(p.c.channelId, p.eventId)) ?? 0) >= cfg.autoPerChannel) return null;
      const group = new Set(groupOf(events, p.eventId).map((e) => e.eventId));
      const r = placeFor({ eventId: p.eventId, city: p.city, order: orderOf(p) }, there.filter((x) => group.has(x.eventId)), ctx);
      return r.ok ? r.out : null;
    };
    const room = (p: (typeof all)[number]) => spot(p) !== null;
    // The title may have changed since it was found: older looks are renewed first, in one call, and judged again.
    const picks = all.filter(room);
    const old = picks.filter((p) => (p.c.ytFetchedAt === null || now - p.c.ytFetchedAt > cfg.candidateFreshMs) && (p.channel.kind === WEBCAM_KIND || isNewYearTitle(p.c.title, years)));
    const again = new Map((await recheckCandidates(deps, old.slice(0, cfg.batchSize).map((p) => p.c.videoId))).map((c) => [c.videoId, c]));
    const stale = new Set(old.map((p) => p.c.videoId));
    let published = 0;
    for (const p of picks) {
      const { channel, eventId } = p;
      const out = spot(p);
      if (!out) continue;
      if (stale.has(p.c.videoId)) {
        const judged = again.get(p.c.videoId);
        if (!judged || judged.state === 'rejected' || autoEvent(judged, channel, events, now, cfg, deps.cities) !== eventId) continue;
      }
      const result = await approveCandidate(deps, { videoId: p.c.videoId, eventId, actor: SYSTEM, auto: true });
      if (!result.ok) {
        if (result.detail === 'mode') return published;
        continue;
      }
      const k = key(p.c.channelId, eventId);
      perChannel.set(k, (perChannel.get(k) ?? 0) + 1);
      there = [
        ...there.filter((x) => !out.includes(x)),
        { sourceId: result.value.sourceId, eventId, videoId: p.c.videoId, order: orderOf(p), status: p.c.liveBroadcastContent, city: p.city },
      ];
      published += 1;
    }
    return published;
  }

  /** The searches of single channels (SPEC-21a, `channelSearches`). */
  async function channelSearches(yt: NonNullable<WatchDeps['youtube']>, channels: StoredStreamChannel[], momentsOf: (c: StoredStreamChannel) => ZoneMoment[], report: WatchReport): Promise<void> {
    let now: number;
    // Lawful search (AC-28, AC-29).
    const live = await deps.streams.candidates({ states: [...LIVE_QUEUE] });
    const liveEvents = new Set(live.filter((c) => !isFacebookId(c.videoId)).map((c) => c.eventId).filter((e): e is string => !!e));
    for (const c of channels) {
      if (c.state !== 'watched') continue;
      now = deps.clock.now();
      const z = searchDue(c, momentsOf(c), (eventId) => liveEvents.has(eventId), now, cfg);
      if (!z) continue;
      const found = await countedCall(deps, 'search', () => yt.search({ channelId: c.channelId }));
      if (!found.ok && !(found.refusal === 'unavailable' || found.refusal === 'invalid')) continue;
      await deps.live.inTransaction(null, (tx) => deps.streams.saveChannel(tx, { channelId: c.channelId, lastSearchAt: now }));
      c.lastSearchAt = now;
      if (!found.ok) continue;
      report.searches += 1;
      report.added += await addFound(found.value.ids, 'search');
    }

    // A running stream nobody announced (SPEC-21b).
    const published = new Set((await deps.live.sources()).filter((s) => !!s.videoId && !s.dead && !s.hidden && !isReserve(s)).map((s) => s.eventId));
    for (const c of [...channels].sort((a, b) => a.priority - b.priority)) {
      if (c.state !== 'watched') continue;
      now = deps.clock.now();
      if (!liveSearchDue(c, momentsOf(c), (eventId) => published.has(eventId), now, cfg)) continue;
      const found = await countedCall(deps, 'search', () => yt.search({ channelId: c.channelId, eventType: 'live' }));
      if (!found.ok && !(found.refusal === 'unavailable' || found.refusal === 'invalid')) continue;
      await deps.live.inTransaction(null, (tx) => deps.streams.saveChannel(tx, { channelId: c.channelId, lastSearchAt: now }));
      c.lastSearchAt = now;
      if (!found.ok) continue;
      report.searches += 1;
      report.added += await addFound(found.value.ids, 'search');
    }
  }

  async function pass(yt: NonNullable<WatchDeps['youtube']>): Promise<WatchReport> {
    const report: WatchReport = { ...idle(), ran: true };
    report.retried = await retryUnchecked(deps);
    const mode = await deps.streams.mode();

    const events = (await deps.events.events()).filter((e) => !e.hidden);
    const momentsOf = (c: StoredStreamChannel): ZoneMoment[] =>
      events.filter((e: LiveEvent) => c.zones.includes(e.zoneId) && (!c.eventIds?.length || c.eventIds.includes(e.eventId))).map((e) => ({ eventId: e.eventId, moment: e.moment }));
    // The push-only channels (thousands) are never loaded here.
    const channels = await deps.streams.channels({ state: 'watched', blacklisted: false, maxPriority: PUSH_ONLY_PRIORITY - 1 });

    let now = deps.clock.now();
    const refreshedIds = new Set<string>();
    const due = channels.filter((c) => refreshDue(c, now, cfg));
    for (const c of due) refreshedIds.add(c.channelId);
    [report.refreshed, report.off] = await refreshChannels(yt, due);

    if (mode === 'off') return finish(yt, report);

    // Playlists (AC-26); a `not-found` playlist → one `channels.list` refresh (AC-27).
    const notFound: StoredStreamChannel[] = [];
    for (const c of channels) {
      now = deps.clock.now();
      const moments = momentsOf(c).map((z) => z.moment);
      if (!playlistDue(c, moments, now, cfg)) continue;
      const playlistId = c.uploadsPlaylistId as string;
      const page = await countedCall(deps, 'playlists', async () => {
        const r = await yt.firstPage(playlistId);
        return r.ok ? { videoIds: r.videoIds, notFound: false } : r.reason === 'not-found' ? { videoIds: [] as string[], notFound: true } : { error: r.reason };
      });
      if (!page.ok) {
        // A failed request was charged: the next read waits for the interval; a refused one (quota) is retried.
        if (page.refusal === 'unavailable' || page.refusal === 'invalid') {
          await deps.live.inTransaction(null, (tx) => deps.streams.saveChannel(tx, { channelId: c.channelId, lastPlaylistAt: now }));
        }
        continue;
      }
      report.playlists += 1;
      await deps.live.inTransaction(null, (tx) => deps.streams.saveChannel(tx, { channelId: c.channelId, lastPlaylistAt: now }));
      c.lastPlaylistAt = now;
      if (page.value.notFound) {
        if (!refreshedIds.has(c.channelId)) notFound.push(c);
        continue;
      }
      report.added += await addFound(page.value.videoIds ?? [], 'playlist');
    }
    if (notFound.length) {
      const [refreshed, off] = await refreshChannels(yt, notFound);
      report.refreshed += refreshed;
      report.off += off;
    }

    if (cfg.channelSearches) await channelSearches(yt, channels, momentsOf, report);
    const found = await wide.run(events);
    report.searches += found.searches;
    report.added += found.added;
    report.rechecked = await recheck(events);
    // First what the rules publish: nobody is asked about a place that has just been taken.
    if (mode === 'auto') report.published = await autopilot(events);
    report.proposed = await propose(events, mode);
    report.subscribed = await renewPush(events);
    return finish(yt, report);
  }

  /** The daily retention closes every pass, in every mode. */
  async function finish(yt: NonNullable<WatchDeps['youtube']>, report: WatchReport): Promise<WatchReport> {
    const now = deps.clock.now();
    if (lastRetentionAt === null || now < lastRetentionAt || now - lastRetentionAt >= RETENTION_RUN_MS) {
      lastRetentionAt = now;
      report.retention = await retention(yt, now);
    }
    return report;
  }

  return {
    async tick() {
      const yt = deps.youtube;
      if (running || !yt) return idle();
      running = true;
      try {
        if (!(await deps.lease.acquire(LIVE_SOURCES_LEASE, leaseTtl))) return idle();
        return await pass(yt);
      } finally {
        running = false;
      }
    },
    release: () => deps.lease.release(LIVE_SOURCES_LEASE),
  };
}

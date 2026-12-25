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
 * 4. one lawful `search.list` per channel and open search window without a live candidate of that event (AC-28,
 *    bucket `search`); a refused search is skipped without a request (AC-29), the playlist watch goes on;
 * 5. close to midnight one search for a RUNNING stream per likely channel whose event has nothing published, and a fresh
 *    look at the waiting New Year candidates (SPEC-21b);
 * 6. in the mode `auto` the autopilot publishes what passes every rule of `domain/live/autopilot.ts` (SPEC-21b);
 * 7. every `RETENTION_RUN_MS` the candidate retention (AC-46): refresh, strip, archive (journal actor system).
 *
 * In the mode `off` steps 3 … 6 do not run: nothing is searched, read or published.
 *
 * Every call goes through `countedCall`: allowed and charged before the request (AC-25); `quotaExceeded` stops that
 * bucket until the quota-day boundary (AC-30) — the queue is never touched by it. Logs and alarms carry codes and
 * counts only.
 */
import { VIDEO_ID_PATTERN } from '@time2fest/contracts';
import type { Actor } from '../audit/ports';
import { isReserve, transition } from '../domain/live/candidates';
import { autoEvent, autopilotMayTouch, autoProposal, isNewYearTitle, seasonYearsOf, WEBCAM_KIND, worthRecheck } from '../domain/live/autopilot';
import { liveSearchDue, playlistDue, refreshDue, searchDue, type ZoneMoment } from '../domain/live/channels';
import type { LiveEvent } from '../domain/live/moment';
import type { YoutubeVideoState } from '../domain/live/status';
import type { LiveLease, SearchSource, StoredCandidate, StoredStreamChannel } from './ports';
import { CLEARED_CANDIDATE_FIELDS, RETENTION_RUN_MS, runCandidateRetention, type Refreshed } from './retention';
import { journalCandidate } from './candidateJournal';
import { videoFields } from './candidateFields';
import { countedCall } from './quotaCall';
import { addCandidates, approveCandidate, journalChannel, recheckCandidates, retryUnchecked, type SourcesDeps } from './sources';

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
  /** Does this official page name this video (SPEC-21b)? Absent = an unknown channel always waits for the owner. */
  evidence?: (url: string, videoId: string) => Promise<boolean>;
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
  retention?: { refreshed: number; stripped: number; archived: number };
}

export interface StreamsWatch {
  tick(): Promise<WatchReport>;
  /** Lets the lease go (graceful stop). */
  release(): Promise<void>;
}

const idle = (): WatchReport => ({ ran: false, retried: 0, refreshed: 0, off: 0, playlists: 0, searches: 0, added: 0, rechecked: 0, published: 0 });

/** The candidate fields of a fresh `videos.list` answer (as the cheap check writes them). */
function youtubeFields(v: YoutubeVideoState, at: number): Partial<StoredCandidate> {
  return { ...(v.channelId ? { channelId: v.channelId } : {}), ...videoFields(v, at) };
}

export function createStreamsWatch(deps: WatchDeps): StreamsWatch {
  const { cfg } = deps;
  let running = false;
  let lastRetentionAt: number | null = null;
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

  /** SPEC-21b: fresh fields for the waiting New Year videos whose midnight is close. */
  async function recheck(channels: readonly StoredStreamChannel[], events: readonly LiveEvent[]): Promise<number> {
    const now = deps.clock.now();
    const years = seasonYearsOf(events);
    const byId = new Map(channels.map((c) => [c.channelId, c]));
    const waiting = await deps.streams.candidates({ states: ['new', 'proposed'] });
    const due = waiting.filter((c) => {
      const channel = c.channelId ? byId.get(c.channelId) : undefined;
      const moments = events.filter((e) => e.eventId === c.eventId || channel?.zones.includes(e.zoneId) || channel?.eventIds?.includes(e.eventId)).map((e) => e.moment);
      return worthRecheck(c, moments, now, cfg, years);
    });
    return (await recheckCandidates(deps, due.slice(0, cfg.batchSize).map((c) => c.videoId))).length;
  }

  /**
   * YouTube push subscriptions: every watched channel, renewed long before its lease ends, a few per pass. Kept in
   * memory — a restart simply subscribes again. A failure is repeated later and stops nothing: the reads go on.
   */
  const pushAskAt = new Map<string, number>();
  async function renewPush(channels: readonly StoredStreamChannel[]): Promise<void> {
    const { subscribe } = deps;
    if (!subscribe) return;
    const now = deps.clock.now();
    const due = channels.filter((c) => c.state === 'watched' && now >= (pushAskAt.get(c.channelId) ?? 0)).slice(0, cfg.pushPerPass);
    await Promise.all(
      due.map(async (c) => {
        const ok = await subscribe(c.channelId);
        pushAskAt.set(c.channelId, now + (ok ? cfg.pushRenewMs : cfg.pushRetryMs));
      }),
    );
  }

  /** The official page of an unknown channel is asked once per `recheckEveryMs` and video. */
  const evidenceSeen = new Map<string, { at: number; yes: boolean }>();
  async function confirmed(c: StoredCandidate): Promise<boolean> {
    if (!deps.evidence || !c.evidenceUrl) return false;
    const now = deps.clock.now();
    const seen = evidenceSeen.get(c.videoId);
    if (seen && now - seen.at < cfg.recheckEveryMs) return seen.yes;
    const yes = await deps.evidence(c.evidenceUrl, c.videoId);
    evidenceSeen.set(c.videoId, { at: now, yes });
    return yes;
  }

  /**
   * SPEC-21b, mode `auto`: the likeliest first (channel priority, then the earlier start). One approval per
   * transaction; a refusal (chain full, the check changed, the mode was switched) leaves the candidate waiting.
   */
  async function autopilot(channels: readonly StoredStreamChannel[], events: readonly LiveEvent[]): Promise<number> {
    const now = deps.clock.now();
    const byId = new Map(channels.map((c) => [c.channelId, c]));
    const years = seasonYearsOf(events);
    const waiting = (await deps.streams.candidates({ states: ['new', 'proposed'] })).filter((c) => autopilotMayTouch(c.stateChangedBy));
    const picks = waiting
      .map((c) => {
        const channel = c.channelId ? byId.get(c.channelId) : undefined;
        return { c, channel, eventId: channel ? autoEvent(c, channel, events, now, cfg) : autoProposal(c, events, now, cfg) };
      })
      .filter((p): p is typeof p & { eventId: string } => p.eventId !== null)
      .sort((a, b) => (a.channel?.priority ?? 9) - (b.channel?.priority ?? 9) || (a.c.scheduledStartTime ?? now) - (b.c.scheduledStartTime ?? now) || (a.c.videoId < b.c.videoId ? -1 : 1));
    if (picks.length === 0) return 0;
    const live = await deps.streams.candidates({ states: ['approved', 'active'] });
    const perChannel = new Map<string, number>();
    const key = (channelId: string | null, eventId: string | null) => `${channelId} ${eventId}`;
    for (const c of live) perChannel.set(key(c.channelId, c.eventId), (perChannel.get(key(c.channelId, c.eventId)) ?? 0) + 1);
    const blacklisted = new Set((await deps.streams.channels({ blacklisted: true })).map((c) => c.channelId));
    let published = 0;
    for (const { c, channel, eventId } of picks) {
      const k = key(c.channelId, eventId);
      if ((perChannel.get(k) ?? 0) >= cfg.autoPerChannel || (c.channelId && blacklisted.has(c.channelId))) continue;
      // The title may have changed since it was found: an older look is renewed first and judged again.
      let judged = c;
      if (c.ytFetchedAt === null || now - c.ytFetchedAt > cfg.candidateFreshMs) {
        const webcamWaits = channel?.kind === WEBCAM_KIND || isNewYearTitle(c.title, years);
        const [again] = webcamWaits ? await recheckCandidates(deps, [c.videoId]) : [];
        if (!again || again.state === 'rejected') continue;
        judged = again;
        const verdict = channel ? autoEvent(judged, channel, events, now, cfg) : autoProposal(judged, events, now, cfg);
        if (verdict !== eventId) continue;
      }
      if (!channel && !(await confirmed(judged))) continue;
      const result = await approveCandidate(deps, { videoId: judged.videoId, eventId, actor: SYSTEM, auto: true });
      if (!result.ok) {
        if (result.detail === 'mode') return published;
        continue;
      }
      perChannel.set(k, (perChannel.get(k) ?? 0) + 1);
      published += 1;
    }
    return published;
  }

  async function pass(yt: NonNullable<WatchDeps['youtube']>): Promise<WatchReport> {
    const report: WatchReport = { ...idle(), ran: true };
    report.retried = await retryUnchecked(deps);
    const mode = await deps.streams.mode();

    const events = (await deps.events.events()).filter((e) => !e.hidden);
    const momentsOf = (c: StoredStreamChannel): ZoneMoment[] =>
      events.filter((e: LiveEvent) => c.zones.includes(e.zoneId) && (!c.eventIds?.length || c.eventIds.includes(e.eventId))).map((e) => ({ eventId: e.eventId, moment: e.moment }));
    const channels = await deps.streams.channels({ state: 'watched', blacklisted: false });

    let now = deps.clock.now();
    const refreshedIds = new Set<string>();
    const due = channels.filter((c) => refreshDue(c, now, cfg));
    for (const c of due) refreshedIds.add(c.channelId);
    [report.refreshed, report.off] = await refreshChannels(yt, due);

    if (mode === 'off') return finish(yt, report);
    await renewPush(channels);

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

    // Lawful search (AC-28, AC-29).
    const live = await deps.streams.candidates({ states: [...LIVE_QUEUE] });
    const liveEvents = new Set(live.map((c) => c.eventId).filter((e): e is string => !!e));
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
    report.rechecked = await recheck(channels, events);
    if (mode === 'auto') report.published = await autopilot(channels, events);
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

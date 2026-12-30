/**
 * The world-wide searches of the night (SPEC-21b), ring 3: takes the slots of `domain/live/wideSearch.ts` that are due,
 * asks YouTube one phrase each and puts what is worth a look into the queue. No Payload import; time is the clock's.
 *
 * - A slot is counted in the quota store BEFORE its search, so neither a restart nor another instance asks it twice.
 * - Free first: the title must say New Year and name a place whose midnight is near or a few hours ahead, the channel must
 *   not be refused. Only then one `videos.list` (class `candidates`) for the rest of the page.
 * - A video of a channel on our list becomes an ordinary candidate (the autopilot's rules); an unknown person's, or a small
 *   local's (`isTrusted`), waits with its event until the watch offers the best of the place. What does not pass is not stored.
 */
import { VIDEO_ID_PATTERN } from '@time2fest/contracts';
import { isNewYearTitle, isTrusted, seasonYearsOf, suggestEvent, type AutoVideo } from '../domain/live/autopilot';
import { isCelebration } from '../domain/live/candidates';
import type { LiveConfig } from '../domain/live/config';
import type { LiveEvent } from '../domain/live/moment';
import { quotaDay } from '../domain/live/quota';
import type { YoutubeVideoState } from '../domain/live/status';
import { dueSlots, isSearched, wideQuery, wideSlots, type WideSlot } from '../domain/live/wideSearch';
import type { SearchItem, SearchSource, StoredStreamChannel } from './ports';
import { countedCall } from './quotaCall';
import { addCandidates, type SourcesDeps } from './sources';

const SYSTEM = Object.freeze({ kind: 'system' as const, id: 'live-sources', label: 'live-sources' });

export interface WideReport {
  searches: number;
  added: number;
}

/** A stranger's stream may be for a midnight hours ahead (SPEC-21b): it waits for it. */
export const aheadOf = (cfg: LiveConfig): LiveConfig => ({ ...cfg, autoLiveBeforeMs: Math.max(cfg.autoLiveBeforeMs, cfg.wideAheadMs) });

/** A running public stream as the title test sees it: the snippet of a live search says nothing else. */
const running = (title: string, channelTitle: string | null): AutoVideo => ({ title, channelTitle, liveBroadcastContent: 'live', scheduledStartTime: null, embeddable: true, privacyStatus: 'public' });

export function createWideSearch(deps: SourcesDeps & { youtube?: SourcesDeps['youtube'] & SearchSource }) {
  const { cfg } = deps;
  const ahead = aheadOf(cfg);
  /** Slots this process has already asked or found asked: no read every minute. */
  const done = new Set<string>();

  /** True for exactly one caller per slot, for ever. */
  async function claim(slot: WideSlot): Promise<boolean> {
    if (done.has(slot.key)) return false;
    done.add(slot.key);
    const day = quotaDay(slot.moment - 1, cfg.dayTimeZone);
    const key = `wide:${slot.key}` as const;
    if ((await deps.quota.usedOf(day, [key]))[0]) return false;
    return (await deps.quota.charge(day, key, 1)) === 1;
  }

  async function take(items: readonly SearchItem[], events: readonly LiveEvent[]): Promise<number> {
    const now = deps.clock.now();
    const years = seasonYearsOf(events);
    const closed = new Set(events.filter((e) => !isSearched(e)).map((e) => e.eventId));
    const placeOf = (video: AutoVideo, channel: StoredStreamChannel | null): string | null => {
      const eventId = suggestEvent(video, channel, events, now, ahead, deps.cities);
      return eventId && !closed.has(eventId) ? eventId : null;
    };
    const fresh = [...new Map(items.filter((i) => VIDEO_ID_PATTERN.test(i.videoId) && isNewYearTitle(i.title, years)).map((i) => [i.videoId, i])).values()];
    if (fresh.length === 0) return 0;
    const known = new Set((await deps.streams.candidates({ videoIds: fresh.map((i) => i.videoId) })).map((c) => c.videoId));
    const rows = new Map((await deps.streams.channels({ channelIds: [...new Set(fresh.map((i) => i.channelId))] })).map((c) => [c.channelId, c]));
    const ours: string[] = [];
    const strangers = new Map<string, StoredStreamChannel | null>();
    for (const i of fresh) {
      if (known.has(i.videoId)) continue;
      const channel = rows.get(i.channelId) ?? null;
      if (channel?.blacklisted || channel?.state === 'off') continue;
      if (channel && isTrusted(channel)) {
        ours.push(i.videoId);
        continue;
      }
      if (!placeOf(running(i.title, i.channelTitle), channel)) continue;
      strangers.set(i.videoId, channel);
    }
    /** The full check of a stranger's video: live now, begun recently, and its title (not cut by the search) still fits. */
    const decide = (v: YoutubeVideoState): string | null => {
      const at = v.actualStartTime ? Date.parse(v.actualStartTime) : Number.NaN;
      if (v.liveBroadcastContent !== 'live' || !(now - at <= cfg.wideStartedWithinMs)) return null;
      const video: AutoVideo = { ...running(v.title ?? '', v.channelTitle ?? null), embeddable: v.embeddable ?? null, privacyStatus: v.privacyStatus ?? null };
      return placeOf(video, strangers.get(v.videoId) ?? null);
    };
    let added = 0;
    for (const input of [{ videoIds: ours }, { videoIds: [...strangers.keys()], decide }]) {
      if (input.videoIds.length === 0) continue;
      const result = await addCandidates(deps, { ...input, origin: 'search', actor: SYSTEM });
      if (result.ok) added += result.value.filter((o) => o.created).length;
    }
    return added;
  }

  return {
    /** Runs the searches due now; `events` = the shown events of the season. */
    async run(events: readonly LiveEvent[]): Promise<WideReport> {
      const report: WideReport = { searches: 0, added: 0 };
      const yt = deps.youtube;
      if (!yt || cfg.wideSearchesPerDay === 0) return report;
      const due = dueSlots(wideSlots(events, cfg), deps.clock.now()).filter((s) => !done.has(s.key));
      if (due.length === 0) return report;
      const at = deps.clock.now();
      // An announced stream that is late does not cover its place any more: somebody else may be on air there.
      const late = (s: { status?: string | null; startsAt?: number | null }) => s.status === 'expected' && s.startsAt != null && s.startsAt < at;
      const covered = new Set((await deps.live.sources()).filter((s) => isCelebration(s) && !late(s)).map((s) => s.eventId));
      for (const slot of due) {
        const query = wideQuery(slot, events, (eventId) => covered.has(eventId));
        // A place may lose its source before midnight: the slot stays free until its window ends.
        if (!query || !(await claim(slot))) continue;
        const found = await countedCall(deps, 'search', () => yt.search({ ...query, eventType: 'live' }));
        if (!found.ok) continue;
        report.searches += 1;
        report.added += await take(found.value.items ?? [], events);
      }
      return report;
    },
  };
}

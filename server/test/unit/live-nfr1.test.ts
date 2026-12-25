/**
 * NFR-1: the poller's day budget on the busiest night. Simulates the poller with a test clock over `data/schedule.json`
 * and the seed chains of `data/streams.json`, each multiplied to 10 ids per event, through the real `schedule.ts`
 * and `quota.ts` (no copy of the planner). Each quota day must stay ≤80 % of the general bucket and within ±1 % of
 * `U = Σ ⌈A(t)/B⌉ + C_adhoc + ⌈N/B⌉·24/6`, where A(t) is the first two ids of every open window and, once per
 * `slowEveryMs`, all of them (SPEC-21b).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LIVE_DEFAULTS } from '../../src/domain/live/config';
import type { LiveEvent } from '../../src/domain/live/moment';
import { playlistDue, refreshDue, type WatchChannel } from '../../src/domain/live/channels';
import { allow, chargeCalls, counterOf, nextDayBoundary, quotaDay, type CallerContext, type QuotaClass, type QuotaState } from '../../src/domain/live/quota';
import { wideSlots } from '../../src/domain/live/wideSearch';
import { channelsFromData } from '../../src/live/importChannels';
import { nextOffWindowCheckAt, planTick, type ScheduledSource } from '../../src/domain/live/schedule';

const cfg = LIVE_DEFAULTS;
const caller: CallerContext = { envClass: 'production', adapter: 'fake' };
const IDS_PER_EVENT = 10;
const HOUR = 60 * 60_000;
/** Whole-night simulations take seconds; the default 5 s is too tight on a loaded machine. */
const SIM_TIMEOUT_MS = 60_000;

interface ScheduleJson {
  zones: { id: string; countries: { cities: { events: { id: string; midnightUtc: string }[] }[] }[] }[];
}
interface StreamsJson {
  chains: { eventId: string; sources: { videoId?: string }[] }[];
}
const read = <T>(rel: string): T => JSON.parse(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')) as T;
const schedule = read<ScheduleJson>('../../../data/schedule.json');
const streams = read<StreamsJson>('../../../data/streams.json');

const events: LiveEvent[] = schedule.zones.flatMap((z) =>
  z.countries.flatMap((c) =>
    c.cities.flatMap((city) => city.events.map((e) => ({ eventId: e.id, zoneId: z.id, moment: Date.parse(e.midnightUtc), nonMidnight: false, hidden: false }))),
  ),
);

/** Ten distinct ids per event: the event's seed videoIds, then synthetic ones. */
function tenIds(eventId: string, seed: readonly string[]): ScheduledSource[] {
  const ids = [...new Set(seed)].slice(0, IDS_PER_EVENT);
  for (let i = 0; ids.length < IDS_PER_EVENT; i++) ids.push(`${eventId}~${i}`);
  return ids.map((videoId, order) => ({ eventId, videoId, order, lastChecked: null, nextOffWindowCheckAt: null }));
}

/** Notes the checks of one tick on the sources, as the poller stores them. */
function markChecked(polled: ScheduledSource[], plan: { windowIds: string[]; offWindowIds: string[] }, now: number): void {
  const checked = new Set([...plan.windowIds, ...plan.offWindowIds]);
  for (const s of polled) {
    if (!checked.has(s.videoId)) continue;
    s.nextOffWindowCheckAt = nextOffWindowCheckAt(now, cfg);
    s.lastChecked = now;
  }
}

/** A(t): the ids asked in one tick, counted from the windows, independently of the planner. */
function askedIds(polled: readonly ScheduledSource[], now: number): number {
  const open = new Set(events.filter((e) => now >= e.moment - cfg.windowBeforeMs && now < e.moment + cfg.windowAfterMs).map((e) => e.eventId));
  const all = now % cfg.slowEveryMs < cfg.tickMs;
  return new Set(polled.filter((s) => open.has(s.eventId) && (all || (s.order ?? 0) < cfg.fastSourcesPerEvent)).map((s) => s.videoId)).size;
}

interface DayResult {
  day: string;
  used: number;
  formula: number;
}

/** `gate`: every call must pass `allow` (the budget case); off → the demand is measured as is. */
function simulate(sources: ScheduledSource[], gate = true): DayResult[] {
  const known = new Set(events.map((e) => e.eventId));
  const polled = sources.filter((s) => known.has(s.eventId));
  const n = new Set(polled.map((s) => s.videoId)).size;
  const firstOpen = Math.min(...events.map((e) => e.moment)) - cfg.windowBeforeMs;
  const lastClose = Math.max(...events.map((e) => e.moment)) + cfg.windowAfterMs;
  // From the start of the quota day of the first window to the end of the quota day of the last one.
  let start = firstOpen;
  while (quotaDay(start - cfg.tickMs, cfg.dayTimeZone) === quotaDay(firstOpen, cfg.dayTimeZone)) start -= cfg.tickMs;
  const end = nextDayBoundary(lastClose, cfg.dayTimeZone);

  let state: QuotaState = {};
  const windowFormula = new Map<string, number>();
  const used = new Map<string, number>();
  for (let now = start; now < end; now += cfg.tickMs) {
    const day = quotaDay(now, cfg.dayTimeZone);
    const plan = planTick(events, polled, now, cfg);
    windowFormula.set(day, (windowFormula.get(day) ?? 0) + Math.ceil(askedIds(polled, now) / cfg.batchSize));

    const windowCalls = Math.ceil(plan.windowIds.length / cfg.batchSize);
    const offCalls = plan.batches.length - windowCalls;
    for (const [cls, calls] of [['statuses', windowCalls], ['off-window', offCalls]] as const) {
      if (calls === 0) continue;
      if (gate) expect(allow(state, cls, now, cfg, caller, calls).ok).toBe(true);
      state = chargeCalls(state, cls, calls, now, cfg).state;
    }
    markChecked(polled, plan, now);
    // Ad-hoc checks (player reports) asked every tick: the ceiling caps them (C_adhoc).
    if (allow(state, 'ad-hoc', now, cfg, caller).ok) state = chargeCalls(state, 'ad-hoc', 1, now, cfg).state;
    used.set(day, counterOf(state, 'queries', now, cfg).used);
  }
  const r = Math.ceil(n / cfg.batchSize) * (24 * HOUR / cfg.offWindowMinMs);
  return [...used].map(([day, u]) => ({ day, used: u, formula: (windowFormula.get(day) ?? 0) + cfg.adHocCeiling + r }));
}

describe('NFR-1 — busiest night within 80 % of the general bucket', () => {
  it('seed chains ×10 ids per event: every quota day ≤ 8 000 and within ±1 % of the formula', () => {
    const seed = streams.chains.flatMap((c) => tenIds(c.eventId, c.sources.flatMap((s) => (s.videoId ? [s.videoId] : []))));
    const days = simulate(seed);
    if (process.env.T2F_NFR1_REPORT) console.info('NFR-1 seed', JSON.stringify(days));
    expect(days.map((d) => d.day)).toEqual(['2026-12-31', '2027-01-01']);
    for (const d of days) {
      expect(d.used, d.day).toBeLessThanOrEqual(cfg.alarmRatio * cfg.buckets.queries.perDay);
      expect(Math.abs(d.used - d.formula), d.day).toBeLessThanOrEqual(d.formula / 100);
    }
  });

  it('every schedule event ×10 ids (demand, not gated): the planner still matches the formula ±2 %', () => {
    const all = events.flatMap((e) => tenIds(e.eventId, []));
    const days = simulate(all, false);
    if (process.env.T2F_NFR1_REPORT) console.info('NFR-1 all events', JSON.stringify(days));
    // A window that opens between two slow checks asks its later ids once more at the next one.
    for (const d of days) expect(Math.abs(d.used - d.formula), d.day).toBeLessThanOrEqual(d.formula / 50);
  }, SIM_TIMEOUT_MS);
});

/**
 * SPEC-21b: the busiest night of the world-wide search — every schedule event with five sources (two celebrations, TV, two
 * webcams), the real channel list, 6 000 push-only channels whose New Year titles arrive all day, the searches of the real
 * plan with their checks, the fresh looks, ad-hoc to its ceiling. Every call passes `allow` first. ≤9 000 units and ≤100
 * searches a day, and no status check is ever refused.
 */
describe('NFR-1 of SPEC-21b — the whole world within one key', () => {
  const PER_EVENT = 5;
  /** New Year titles a minute from the push: the evening before midnight of the big zones brings many at once. */
  const PUSHED_PER_MINUTE = 40;
  const UNITS = 9_000;

  it('305 events, 1 525 sources, 6 000 push-only channels, 95 searches: each day ≤ 9 000 units and ≤ 100 searches', () => {
    expect(events).toHaveLength(305);
    const file = channelsFromData(read('../../../data/stream-channels.json')).channels;
    const polled: ScheduledSource[] = events.flatMap((e) => Array.from({ length: PER_EVENT }, (_, order) => ({ eventId: e.eventId, videoId: `${e.eventId}~${order}`, order, lastChecked: null, nextOffWindowCheckAt: null })));
    const channels = [
      ...file.map((ch) => ({
        c: { state: 'watched', kind: ch.kind, priority: ch.priority, uploadsPlaylistId: null, uploadsFetchedAt: null, lastPlaylistAt: null } as WatchChannel,
        moments: events.filter((e) => ch.zones.includes(e.zoneId) && (!ch.eventIds.length || ch.eventIds.includes(e.eventId))).map((e) => e.moment),
      })),
      ...Array.from({ length: 6_000 }, () => ({ c: { state: 'watched', kind: 'tv', priority: 4, uploadsPlaylistId: 'UU', uploadsFetchedAt: 0, lastPlaylistAt: null } as WatchChannel, moments: [] as number[] })),
    ];
    const slots = wideSlots(events, cfg);
    const start = Date.parse('2026-12-30T08:00:00Z');
    const end = Date.parse('2027-01-02T08:00:00Z');
    const moments = [...new Set(events.map((e) => e.moment))];
    let state: QuotaState = {};
    const days = new Map<string, Record<string, number>>();
    const refused = { statuses: 0, others: 0 };
    let unchecked = 0;
    for (let now = start; now < end; now += cfg.tickMs) {
      const day = quotaDay(now, cfg.dayTimeZone);
      const d = days.get(day) ?? { statuses: 0, 'off-window': 0, 'ad-hoc': 0, candidates: 0, playlists: 0, search: 0, used: 0 };
      days.set(day, d);
      const call = (cls: QuotaClass, calls = 1): boolean => {
        if (!allow(state, cls, now, cfg, caller, calls).ok) {
          if (cls !== 'ad-hoc') refused[cls === 'statuses' ? 'statuses' : 'others'] += 1;
          return false;
        }
        state = chargeCalls(state, cls, calls, now, cfg).state;
        d[cls] = (d[cls] ?? 0) + calls;
        return true;
      };
      const plan = planTick(events, polled, now, cfg);
      const windowCalls = Math.ceil(plan.windowIds.length / cfg.batchSize);
      const offCalls = plan.batches.length - windowCalls;
      if (windowCalls) call('statuses', windowCalls);
      if (offCalls) call('off-window', offCalls);
      markChecked(polled, plan, now);
      call('ad-hoc');
      if ((now - start) % cfg.watchPassMs === 0) {
        // One pass of the watch: the pushed videos in batches, the fresh looks while some midnight is near.
        unchecked += PUSHED_PER_MINUTE;
        const taken = Math.min(unchecked, cfg.uncheckedPerPass);
        if (call('candidates', Math.ceil(taken / cfg.batchSize))) unchecked -= taken;
        if ((now - start) % cfg.recheckPassMs === 0 && moments.some((m) => now >= m - cfg.autoLiveBeforeMs && now <= m + cfg.autoStartAfterMs)) call('candidates');
        for (const s of slots) if (s.at <= now && s.at > now - cfg.watchPassMs && call('search')) call('candidates', 2);
        for (const ch of channels) {
          if (refreshDue(ch.c, now, cfg) && call('playlists')) Object.assign(ch.c, { uploadsPlaylistId: 'UU', uploadsFetchedAt: now });
          if (playlistDue(ch.c, ch.moments, now, cfg) && call('playlists')) ch.c.lastPlaylistAt = now;
        }
      }
      d.used = counterOf(state, 'queries', now, cfg).used;
    }
    if (process.env.T2F_NFR1_REPORT) console.info('NFR-1 SPEC-21b', JSON.stringify([...days]), JSON.stringify(refused), unchecked);
    expect(refused).toEqual({ statuses: 0, others: 0 });
    expect(unchecked).toBe(0);
    for (const [day, d] of days) {
      expect(d.used, day).toBeLessThanOrEqual(UNITS);
      expect(d.search, day).toBeLessThanOrEqual(cfg.buckets.search.perDay);
    }
  }, SIM_TIMEOUT_MS);
});

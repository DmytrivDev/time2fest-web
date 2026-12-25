/**
 * What the status poller checks in one tick (SPEC-12 AC-25, AC-26, NFR-1), ring 1 — pure, time is a parameter.
 *
 * - Open windows: the distinct videoIds of every not hidden event whose window is open, in one merged cycle,
 *   batched by B, so a tick makes exactly ⌈A/B⌉ calls (AC-25).
 * - SPEC-21b: with a dozen sources per event only the first ones are asked every tick (`isFast`): the first two that can
 *   be shown and the first one that is live, so a dead main is replaced at once. The rest of an open window is asked on a
 *   grid of `slowEveryMs`, all together.
 * - Off-window: a videoId outside every open window is due when its `nextOffWindowCheckAt` has come (or it was
 *   never checked). The next time is the first point of a grid of step `offWindowMin` (from the epoch) at or after
 *   `lastChecked + offWindowMin`, capped by `lastChecked + offWindowMax` — so the interval is in
 *   [offWindowMin, offWindowMax] (AC-26) and all off-window ids fall due together, which keeps their calls at
 *   ⌈N/B⌉ per grid point (the `R` term of NFR-1).
 */
import type { LiveConfig } from './config';
import { openWindowEvents, type LiveEvent } from './moment';

export interface ScheduledSource {
  eventId: string;
  videoId: string;
  /** Epoch ms; `null` = never checked off-window (due now). */
  nextOffWindowCheckAt?: number | null;
  /** Place in the chain; absent = the order of the list. */
  order?: number;
  /** Dead, hidden or ended by hand: never one of the first. */
  out?: boolean;
  live?: boolean;
  /** Epoch ms of the last check; absent = never. */
  lastChecked?: number | null;
}

export interface TickPlan {
  /** Distinct ids of the open windows asked in this tick (A). */
  windowIds: string[];
  /** Distinct ids due for an off-window check, none of them in `windowIds`. */
  offWindowIds: string[];
  /** `videos.list` calls of the tick: window batches first, then off-window ones. */
  batches: string[][];
}

/** Splits ids into consecutive batches of at most `size`. */
export function batchesOf(ids: readonly string[], size: number): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

/** The sources of each event asked every tick: the first `fastSourcesPerEvent` that can be shown and the first live one. */
export function fastSources<S extends ScheduledSource>(sources: readonly S[], cfg: LiveConfig): Set<S> {
  const byEvent = new Map<string, S[]>();
  for (const s of sources) {
    if (s.out || !s.videoId) continue;
    const list = byEvent.get(s.eventId);
    if (list) list.push(s);
    else byEvent.set(s.eventId, [s]);
  }
  const fast = new Set<S>();
  for (const list of byEvent.values()) {
    const sorted = [...list].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    for (const s of sorted.slice(0, cfg.fastSourcesPerEvent)) fast.add(s);
    const live = sorted.find((s) => s.live);
    if (live) fast.add(live);
  }
  return fast;
}

/** A source of an open window that is not one of the first: due when the grid of `slowEveryMs` moved since its check. */
const slowDue = (s: ScheduledSource, now: number, cfg: LiveConfig): boolean =>
  s.lastChecked == null || Math.floor(now / cfg.slowEveryMs) > Math.floor(s.lastChecked / cfg.slowEveryMs);

/** The tick's calls (AC-25) plus the due off-window checks (AC-26). Sources of hidden events are never asked (AC-10). */
export function planTick(events: readonly LiveEvent[], sources: readonly ScheduledSource[], now: number, cfg: LiveConfig): TickPlan {
  const open = new Set(openWindowEvents(events, now, cfg).map((e) => e.eventId));
  const inOpen = sources.filter((s) => open.has(s.eventId) && s.videoId);
  const fast = fastSources(inOpen, cfg);
  const windowIds = [...new Set(inOpen.filter((s) => fast.has(s) || slowDue(s, now, cfg)).map((s) => s.videoId))];
  const inWindow = new Set(inOpen.map((s) => s.videoId));
  const hidden = new Set(events.filter((e) => e.hidden).map((e) => e.eventId));
  const due = new Set<string>();
  for (const s of sources) {
    if (!s.videoId || inWindow.has(s.videoId) || hidden.has(s.eventId)) continue;
    if (s.nextOffWindowCheckAt == null || s.nextOffWindowCheckAt <= now) due.add(s.videoId);
  }
  // An id shared with a hidden event's source but due through a visible one stays due; one asked only by hidden
  // events never is.
  const offWindowIds = [...due];
  return {
    windowIds,
    offWindowIds,
    batches: [...batchesOf(windowIds, cfg.batchSize), ...batchesOf(offWindowIds, cfg.batchSize)],
  };
}

/** When a source checked at `checkedAt` (in or out of a window) is next due off-window. */
export function nextOffWindowCheckAt(checkedAt: number, cfg: LiveConfig): number {
  const step = cfg.offWindowMinMs;
  const earliest = checkedAt + step;
  const onGrid = Math.ceil(earliest / step) * step;
  return Math.min(onGrid, checkedAt + cfg.offWindowMaxMs);
}

/** Units of a tick plan. */
export function unitsOf(plan: TickPlan, cfg: LiveConfig): number {
  return plan.batches.length * cfg.unitsPerListCall;
}

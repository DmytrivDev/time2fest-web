/**
 * Channel watch rules of the stream sources (SPEC-21a [А4], [А5], AC-6, AC-26 … AC-28), ring 1 — pure: time and
 * configuration are parameters, no I/O, no clock. Only `watched` channels off the blacklist are read or searched.
 */
import { PUSH_ONLY_PRIORITY, type ChannelState } from '@time2fest/contracts';
import type { LiveConfig } from './config';

/** A channel as the watch pass reads it (times as epoch ms, absent = `null`). */
export interface WatchChannel {
  state: ChannelState;
  blacklisted?: boolean | null;
  uploadsPlaylistId?: string | null;
  uploadsFetchedAt?: number | null;
  lastPlaylistAt?: number | null;
  kind?: string;
  priority?: number;
}

/** One event of the channel's zones and its moment. */
export interface ZoneMoment {
  eventId: string;
  moment: number;
}

/** A push-only channel (SPEC-21b) is never read, refreshed or searched: its notifications are all we take. */
export const isPushOnly = (c: Pick<WatchChannel, 'priority'>): boolean => (c.priority ?? 0) >= PUSH_ONLY_PRIORITY;
const watchable = (c: WatchChannel): boolean => c.state === 'watched' && c.blacklisted !== true && !isPushOnly(c);

/** `now` is inside `[moment − playlistNearBefore; moment + playlistNearAfter)` of one of the channel's zone moments. */
export function nearMidnight(moments: readonly number[], now: number, cfg: LiveConfig): boolean {
  return moments.some((m) => now >= m - cfg.playlistNearBeforeMs && now < m + cfg.playlistNearAfterMs);
}

/** The last priority that gets the close reads and the search for running streams (SPEC-21b): the quota goes to the likely ones. */
const CLOSE_PRIORITY = 2;
const close = (c: Pick<WatchChannel, 'kind' | 'priority'>): boolean => c.kind !== 'webcam' && (c.priority ?? CLOSE_PRIORITY + 1) <= CLOSE_PRIORITY;

/** The period of the uploads playlist read now ([А4]; SPEC-21b: webcams evenly, likely channels often just before midnight). */
export function playlistIntervalMs(moments: readonly number[], now: number, cfg: LiveConfig, channel: Pick<WatchChannel, 'kind' | 'priority'> = {}): number {
  const final = moments.some((m) => now >= m - cfg.playlistFinalBeforeMs && now < m + cfg.playlistFinalAfterMs);
  // Many cameras restart as a new video every day: right before midnight a dead reserve is replaced within the hour.
  if (channel.kind === 'webcam') return final ? cfg.playlistNearEveryMs : cfg.playlistWebcamEveryMs;
  if (final && close(channel)) return cfg.playlistFinalEveryMs;
  return nearMidnight(moments, now, cfg) ? cfg.playlistNearEveryMs : cfg.playlistEveryMs;
}

/** Is a `playlistItems.list` of this channel due (AC-26)? Needs a known uploads playlist. */
export function playlistDue(channel: WatchChannel, moments: readonly number[], now: number, cfg: LiveConfig): boolean {
  if (!watchable(channel) || !channel.uploadsPlaylistId) return false;
  if (channel.lastPlaylistAt == null) return true;
  return now - channel.lastPlaylistAt >= playlistIntervalMs(moments, now, cfg, channel);
}

/** Is a `channels.list` refresh of the uploads playlist due (AC-27: unknown or older than `channelRefreshMs`)? */
export function refreshDue(channel: WatchChannel, now: number, cfg: LiveConfig): boolean {
  if (!watchable(channel)) return false;
  if (!channel.uploadsPlaylistId || channel.uploadsFetchedAt == null) return true;
  return now - channel.uploadsFetchedAt >= cfg.channelRefreshMs;
}

/** `now` is inside the search window `[moment − searchFrom; moment − searchTo]` of a moment ([А5]). */
export function inSearchWindow(moment: number, now: number, cfg: LiveConfig): boolean {
  return now >= moment - cfg.searchFromMs && now <= moment - cfg.searchToMs;
}

/**
 * The event a lawful search of this channel is due for now (AC-28), or `null`: the earliest zone moment whose search
 * window is open, not searched yet in that window (`lastSearchAt` before the window start) and without a candidate
 * of that event in `proposed`, `approved` or `active` (`hasLiveCandidate`).
 */
export function searchDue(
  channel: WatchChannel & { lastSearchAt?: number | null },
  moments: readonly ZoneMoment[],
  hasLiveCandidate: (eventId: string) => boolean,
  now: number,
  cfg: LiveConfig,
): ZoneMoment | null {
  // SPEC-21b: the few searches of a day are kept for the surest channels of one place; the uploads page shows the
  // announced streams of all (checked on the real API, 2026-12-25).
  if (new Set(moments.map((z) => z.moment)).size > 1) return null;
  if (!watchable(channel) || channel.kind === 'webcam' || (channel.priority ?? 1) > 1) return null;
  const open = moments.filter((z) => inSearchWindow(z.moment, now, cfg)).sort((a, b) => a.moment - b.moment || (a.eventId < b.eventId ? -1 : 1));
  for (const z of open) {
    if (channel.lastSearchAt != null && channel.lastSearchAt >= z.moment - cfg.searchFromMs) continue;
    if (hasLiveCandidate(z.eventId)) continue;
    return z;
  }
  return null;
}

/**
 * The event a search for a RUNNING stream of this channel is due for (SPEC-21b), or `null`: once per moment, right
 * before midnight, only for the likely channels and only while the event has nothing published (`hasSource`).
 */
export function liveSearchDue(
  channel: WatchChannel & { lastSearchAt?: number | null },
  moments: readonly ZoneMoment[],
  hasSource: (eventId: string) => boolean,
  now: number,
  cfg: LiveConfig,
): ZoneMoment | null {
  if (!watchable(channel) || !close(channel)) return null;
  for (const z of moments) {
    const from = z.moment - cfg.liveSearchFromMs;
    if (now < from || now > z.moment + cfg.liveSearchToMs) continue;
    if (channel.lastSearchAt != null && channel.lastSearchAt >= from) continue;
    if (!hasSource(z.eventId)) return z;
  }
  return null;
}

/** One more channel may enter `watched` (AC-6; else `limit`). */
export function canWatchMore(watchedCount: number, cfg: LiveConfig): boolean {
  return watchedCount < cfg.maxWatchedChannels;
}

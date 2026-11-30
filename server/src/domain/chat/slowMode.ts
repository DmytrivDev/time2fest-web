/**
 * Effective slow mode of a chat room (SPEC-16 [П-5], [А7]; AC-20 … AC-23, AC-43, AC-44, EC-11, EC-12), ring 1: pure,
 * `now` always passed in (NFR-7).
 *
 * effective = max(manual, spike, fallback, night); the night source (unattended mode) applies to `world` only.
 * Automatic sources never change the manual value, so leaving the unattended mode keeps the owner's setting.
 *
 * Spike: messages of the room counted in one-second buckets; the rate is the sum of the last 60 completed seconds. The
 * spike is on while the last second at or above `spikePerMinute` (`lastAboveAt`) is less than 5 minutes old — so it
 * turns off after 5 consecutive minutes below the threshold.
 */

/** A spike ends after this long with the rate below the threshold (AC-22). */
export const SPIKE_OFF_MS = 5 * 60_000;
/** The sliding window of the spike rate, in one-second buckets. */
export const SPIKE_WINDOW_S = 60;

export interface SlowSources {
  room: string;
  /** The owner's value (`chat_room_settings`, else the config default); 0 = off. */
  manual: number;
  spikeOn: boolean;
  /** The moderation task is in state `fallback` (AI down, slow or ceiling reached). */
  fallback: boolean;
  /** The unattended mode is on. */
  unattended: boolean;
}

export interface SlowSettings {
  spikeSlowSeconds: number;
  fallbackSlowSeconds: number;
  unattendedWorldSlowSeconds: number;
}

/** The effective slow-mode seconds of a room ([А7]). */
export function effectiveSlow(s: SlowSources, cfg: SlowSettings): number {
  return Math.max(
    Math.max(0, s.manual),
    s.spikeOn ? cfg.spikeSlowSeconds : 0,
    s.fallback ? cfg.fallbackSlowSeconds : 0,
    s.unattended && s.room === 'world' ? cfg.unattendedWorldSlowSeconds : 0,
  );
}

/** The second index of an instant. */
export const secondOf = (now: number): number => Math.floor(now / 1000);

/** Messages in the 60 completed seconds before `now` (`buckets`: second index → count). */
export function spikeRate(buckets: ReadonlyMap<number, number>, now: number): number {
  const last = secondOf(now) - 1;
  let sum = 0;
  for (const [sec, count] of buckets) if (sec <= last && sec > last - SPIKE_WINDOW_S) sum += count;
  return sum;
}

/** The new `lastAboveAt` after one observation of the rate at `now` (unchanged while below). */
export function nextLastAbove(lastAboveAt: number | null, rate: number, perMinute: number, now: number): number | null {
  return rate >= perMinute ? now : lastAboveAt;
}

/** Whether the spike source is on at `now` (AC-22): the rate was at or above the threshold less than 5 min ago. */
export function spikeOn(lastAboveAt: number | null, now: number): boolean {
  return lastAboveAt !== null && now >= lastAboveAt && now - lastAboveAt < SPIKE_OFF_MS;
}

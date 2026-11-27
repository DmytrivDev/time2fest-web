/**
 * Greetings counter rules (SPEC-15 [А9], AC-30, AC-31), domain ring: pure. The server never hides a regular
 * message; it only counts identical short greetings so a row `greetings-counter` can be published for viewers
 * who asked for the quiet mode. `greetingKey` normalises (lower case, no punctuation, no emoji), `midnightOf`
 * finds the midnight event whose 10-minute span a time falls in, `counterFor` turns the identical-message counts
 * of one room-minute into the counter (from the `threshold`-th identical on).
 */
import type { GreetingsCounterConfig } from './config';

/** The part of a season event the span rule reads. */
export interface GreetingMidnight {
  readonly eventId: string;
  readonly countryIso: string;
  readonly momentMs: number;
}

export const MINUTE_MS = 60_000;
export const wholeMinute = (at: number): number => Math.floor(at / MINUTE_MS);

/** Lower-case letters, digits and single spaces only; null when empty or longer than `maxLen`. */
export function greetingKey(text: string | null, maxLen: number): string | null {
  if (text === null) return null;
  const key = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (key === '' || [...key].length > maxLen) return null;
  return key;
}

/**
 * The midnight event of `room` whose span `[moment, moment + spanMs)` holds `at` (the latest one when several);
 * a country room looks at its own country's events, `world` at every event. `null` outside every span.
 */
export function midnightOf(room: string, at: number, midnights: readonly GreetingMidnight[], cfg: Pick<GreetingsCounterConfig, 'spanMs'>): GreetingMidnight | null {
  const iso = room.startsWith('country:') ? room.slice('country:'.length) : null;
  if (room !== 'world' && iso === null) return null;
  let best: GreetingMidnight | null = null;
  for (const m of midnights) {
    if (iso !== null && m.countryIso.toUpperCase() !== iso) continue;
    if (!Number.isFinite(m.momentMs) || at < m.momentMs || at >= m.momentMs + cfg.spanMs) continue;
    if (best === null || m.momentMs > best.momentMs || (m.momentMs === best.momentMs && m.eventId > best.eventId)) best = m;
  }
  return best;
}

export const inSpan = (room: string, at: number, midnights: readonly GreetingMidnight[], cfg: Pick<GreetingsCounterConfig, 'spanMs'>): boolean =>
  midnightOf(room, at, midnights, cfg) !== null;

/** One counted message of a room-minute (the caller already dropped pass authors and messages outside the span). */
export interface CountedGreeting {
  key: string;
  flagCode: string | null;
  createdAt: number;
  eventId: string;
}

export interface GreetingsCounter {
  count: number;
  flagCodes: string[];
  eventId: string;
}

export const FLAGS_MAX = 5;

/**
 * `count` = identical messages from the `threshold`-th on, summed over the keys of the minute (10 identical with
 * threshold 4 → 7); `flagCodes` = distinct flags of those counted messages, at most 5, in order of appearance;
 * `eventId` = the midnight event of the latest counted message. `null` when no key reached the threshold.
 */
export function counterFor(messages: readonly CountedGreeting[], threshold: number): GreetingsCounter | null {
  const sorted = [...messages].sort((a, b) => a.createdAt - b.createdAt);
  const seen = new Map<string, number>();
  let count = 0;
  const flags: string[] = [];
  let eventId = '';
  for (const m of sorted) {
    const n = (seen.get(m.key) ?? 0) + 1;
    seen.set(m.key, n);
    if (n < threshold) continue;
    count += 1;
    eventId = m.eventId;
    if (m.flagCode !== null && m.flagCode !== '' && !flags.includes(m.flagCode) && flags.length < FLAGS_MAX) flags.push(m.flagCode);
  }
  return count === 0 ? null : { count, flagCodes: flags, eventId };
}

/**
 * The rank of the videos of strangers that wait for a verdict (SPEC-21b), ring 1 — pure. A place may bring a hundred
 * streams: only the best `wideWaitingPerEvent` are asked about, the rest waits and is offered when a place is free.
 *
 * The first difference decides: a place without a source yet · the city of the catalog before the others · more people
 * watching now · a surer title (city, neighbour city, country, only a flag) · the bigger city · the earlier start. The best
 * of every city go first, so ten streams of the capital do not hide the only one of another city.
 */
import { titlePlace } from './places';

export interface Waiting {
  videoId: string;
  channelId: string | null;
  /** The event already has a celebration. */
  covered: boolean;
  /** Key and population of a city outside the catalog; `null` = the event's own. */
  city: { key: string; pop: number } | null;
  viewers: number | null;
  /** How surely the title names the place (`certaintyOf`). */
  certainty: number;
  startedAt: number | null;
}

/** Negative = `a` goes first. */
export function compareWaiting(a: Waiting, b: Waiting): number {
  return (
    Number(a.covered) - Number(b.covered) ||
    Number(a.city !== null) - Number(b.city !== null) ||
    (b.viewers ?? 0) - (a.viewers ?? 0) ||
    b.certainty - a.certainty ||
    (b.city?.pop ?? 0) - (a.city?.pop ?? 0) ||
    (a.startedAt ?? Number.MAX_SAFE_INTEGER) - (b.startedAt ?? Number.MAX_SAFE_INTEGER) ||
    (a.videoId < b.videoId ? -1 : a.videoId > b.videoId ? 1 : 0)
  );
}

/** The best `limit` of one place: one per channel, none of `channels` (they are there already), every city in turn. */
export function bestWaiting<T extends Waiting>(list: readonly T[], channels: ReadonlySet<string>, limit: number): T[] {
  const seen = new Set(channels);
  const turns = new Map<string, number>();
  return [...list]
    .sort(compareWaiting)
    .filter((w) => {
      if (w.channelId === null) return true;
      if (seen.has(w.channelId)) return false;
      seen.add(w.channelId);
      return true;
    })
    .map((w) => {
      const turn = turns.get(w.city?.key ?? '') ?? 0;
      turns.set(w.city?.key ?? '', turn + 1);
      return { w, turn };
    })
    .sort((a, b) => a.turn - b.turn)
    .slice(0, Math.max(0, limit))
    .map(({ w }) => w);
}

/** How sure the place of a title is: 3 its city, 2 a neighbour city, 1 the country, 0 a flag or nothing. */
export const certaintyOf = (title: string | null | undefined, eventId: string, city: Waiting['city']): number => (city ? 2 : titlePlace(title ?? '', eventId));

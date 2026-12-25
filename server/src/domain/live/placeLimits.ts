/**
 * How many streams one place shows (SPEC-21b, owner decision 2026-12-25), ring 1 — pure. A country within one midnight
 * shows up to three cities, a city one main stream, one TV channel and two webcams.
 *
 * - A city of the catalog is an event of its own and always stays; three of them and more leave no room for another city.
 *   Otherwise the other cities stand at the country's main event under their own names.
 * - In a city's main place a channel of our lists goes before a stranger. A new city takes the place of a weaker one: by
 *   what it shows, then whose it is, then (nothing on air there yet) by its population.
 * - The stream the country watches right now is not touched around midnight, unless it is dead.
 * - A Facebook live is the last resort: one per country and midnight, only while the city has no main stream, behind the
 *   webcams. A YouTube celebration found later takes the main place, the Facebook one stays as the reserve.
 * - What the owner added is outside the limits: it is never taken off, and a listed celebration may stand beside it.
 */
import { FACEBOOK_ORDER, UNKNOWN_ORDER, RESERVE_ORDER, TV_ORDER, type LiveConfig } from './config';
import type { LiveEvent } from './moment';

export type PlaceClass = 'main' | 'tv' | 'webcam' | 'facebook';
export const classOf = (order: number): PlaceClass => (order >= FACEBOOK_ORDER ? 'facebook' : order >= RESERVE_ORDER ? 'webcam' : order >= TV_ORDER ? 'tv' : 'main');

export type PlaceShares = Pick<LiveConfig, 'mainPerCity' | 'tvPerCity' | 'webcamsPerCity'>;
/** How many streams of the class of `order` a city shows. */
export const shareOf = (order: number, cfg: PlaceShares): number => ({ main: cfg.mainPerCity, tv: cfg.tvPerCity, webcam: cfg.webcamsPerCity, facebook: 1 })[classOf(order)];

export interface PlacedSource {
  sourceId: string;
  eventId: string;
  order: number;
  platform?: string | null;
  videoId?: string | null;
  dead?: boolean | null;
  hidden?: boolean | null;
  override?: string | null;
  status?: string | null;
  /** The city outside the catalog; `null` = the event's own. */
  city?: { key: string } | null;
}

export interface PlaceRequest {
  eventId: string;
  /** Key and population of a city outside the catalog. */
  city: { key: string; pop: number } | null;
  /** The order tells the class and whose stream it is (`orderIn`). */
  order: number;
  platform?: string;
}

export interface PlaceContext {
  events: readonly LiveEvent[];
  /** Source ids the owner added by hand. */
  byHand: ReadonlySet<string>;
  /** Population of a city by its key. */
  population: (key: string) => number;
  now: number;
  cfg: PlaceShares & Pick<LiveConfig, 'citiesPerCountry' | 'mainFreezeMs'>;
}

export type Placement<S> = { ok: true; out: S[] } | { ok: false };
const NO = { ok: false } as const;

/** The events of one country at one midnight (an event without a country stands alone). */
export function groupOf(events: readonly LiveEvent[], eventId: string): LiveEvent[] {
  const e = events.find((x) => x.eventId === eventId);
  if (!e) return [];
  return e.country === undefined ? [e] : events.filter((x) => !x.hidden && x.country === e.country && x.moment === e.moment);
}

const shown = (s: PlacedSource): boolean => !!s.videoId && s.dead !== true && s.hidden !== true && s.override !== 'hidden';
/** A camera or a TV the owner hid still holds its place: another one does not come instead. */
const holds = (s: PlacedSource): boolean => (classOf(s.order) === 'main' || s.platform === 'facebook' ? shown(s) : !!s.videoId && s.dead !== true);
/** 1 = a channel of our lists, 2 = a stranger. */
const standing = (order: number): number => (order >= UNKNOWN_ORDER ? 2 : 1);
const CLASS_RANK: Readonly<Record<PlaceClass, number>> = { main: 0, tv: 1, webcam: 2, facebook: 3 };

/** What the country watches now: the first live source of its main event. */
export function currentMain<S extends PlacedSource>(sources: readonly S[], group: readonly LiveEvent[]): S | undefined {
  const main = group.find((e) => e.main) ?? group[0];
  return sources.filter((s) => s.eventId === main?.eventId && shown(s) && s.status === 'live').sort((a, b) => a.order - b.order || (a.sourceId < b.sourceId ? -1 : 1))[0];
}

/** May one more source stand there, and which ones leave for it. `sources` = every source of the group's events. */
export function placeFor<S extends PlacedSource>(ask: PlaceRequest, sources: readonly S[], ctx: PlaceContext): Placement<S> {
  const { cfg, now } = ctx;
  const group = groupOf(ctx.events, ask.eventId);
  const event = group.find((e) => e.eventId === ask.eventId);
  if (!event) return NO;
  const cls = classOf(ask.order);
  const active = sources.filter(holds);
  const frozen = Math.abs(now - event.moment) <= cfg.mainFreezeMs ? currentMain(sources, group) : undefined;
  const mayGo = (s: S) => s !== frozen && !ctx.byHand.has(s.sourceId);
  const out: S[] = [];

  // The city's own places.
  const key = ask.city?.key ?? null;
  const there = active.filter((s) => (s.city?.key ?? null) === key && (key !== null || s.eventId === ask.eventId));
  const facebook = ask.platform === 'facebook' || cls === 'facebook';
  if (facebook && (active.some((s) => s.platform === 'facebook') || there.some((s) => classOf(s.order) === 'main'))) return NO;
  const peers = there.filter((s) => classOf(s.order) === cls);
  if (peers.length >= shareOf(ask.order, cfg)) {
    if (cls !== 'main') return NO;
    const mine = standing(ask.order);
    if (peers.some((s) => standing(s.order) <= mine && !ctx.byHand.has(s.sourceId))) return NO;
    // Only the owner's own stand there: a listed celebration comes beside them, a stranger's does not.
    const weaker = peers.filter((s) => !ctx.byHand.has(s.sourceId));
    if (mine >= standing(UNKNOWN_ORDER) || weaker.some((s) => !mayGo(s))) return NO;
    out.push(...weaker);
  }
  if (key === null || there.length > 0) return { ok: true, out };

  // One more city.
  const room = cfg.citiesPerCountry - Math.max(1, group.length);
  if (room <= 0) return NO;
  const cities = new Map<string, S[]>();
  for (const s of active) if (s.city) cities.set(s.city.key, [...(cities.get(s.city.key) ?? []), s]);
  if (cities.size < room) return { ok: true, out };
  const weight = (list: readonly S[]) => Math.min(...list.map((s) => CLASS_RANK[classOf(s.order)] * 10 + standing(s.order)));
  const mine = CLASS_RANK[cls] * 10 + standing(ask.order);
  const [weakest] = [...cities].sort((a, b) => weight(b[1]) - weight(a[1]) || ctx.population(a[0]) - ctx.population(b[0]) || (a[0] < b[0] ? -1 : 1));
  if (!weakest || !weakest[1].every(mayGo)) return NO;
  const theirs = weight(weakest[1]);
  const bigger = mine === theirs && (ask.city?.pop ?? 0) > ctx.population(weakest[0]) && weakest[1].every((s) => s.status !== 'live');
  return mine < theirs || bigger ? { ok: true, out: [...out, ...weakest[1]] } : NO;
}

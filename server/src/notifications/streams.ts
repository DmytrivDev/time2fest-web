/**
 * SPEC-21b: «a stream has gone on air in a country of my schedule», application ring. One pass every `STREAM_NOTIF_TICK_MS`
 * reads what is public now and creates one item per event and class (`stream:<season>:<eventId>:<class>`): the main
 * celebration, a local TV channel, a webcam, each behind its own switch.
 *
 * - When: a stream takes the place of the scene `STREAM_LEADS_MS` before midnight (celebration, TV, webcam), so one that is
 *   already on air is told then; the main celebration of a headline place is told at once. Nothing after midnight + `STREAM_NOTIF_UNTIL_MS`.
 * - The state is the stored sources, not an event in memory, so a restart loses nothing: the next pass finds the same
 *   streams, and the key keeps every person at one item. The done-mark in the fast store only saves the repeated scan.
 * - One process works at a time (a lease in the fast store). An idle pass costs one row: the sources are read only when the
 *   live version moved, an event's window opened, or `RECHECK_MS` went by.
 * - The main class goes first over all events: at one midnight there may be dozens of places.
 */
import { NOTIF_STREAM_CLASSES, type NotifStream, type NotifStreamClass, type StreamChain, type StreamSource } from '@time2fest/contracts';
import { HEADLINE_EVENTS, STREAM_LEADS_MS } from '@time2fest/rules/schedule';
import type { LiveEvent } from '../domain/live/moment';
import { notifKeys } from '../domain/notifications/keys';
import { firstOpenSeason, type SeasonCtx } from '../domain/rights/passSeason';
import type { FastStore } from '../ports';
import type { RightsQuery } from '../rights/ports';
import { liveHref, notifyScheduled, type LiveCountry } from './live';
import type { NewNotif } from './ports';

export const STREAM_NOTIF_TICK_MS = 10_000;
/** After the event's midnight a new stream is still news for this long. */
export const STREAM_NOTIF_UNTIL_MS = 10 * 60_000;
/** The events (moments, corrections) and the sources are read again at least this often. */
const RECHECK_MS = 60_000;
const LEAD: Record<NotifStreamClass, number> = { main: STREAM_LEADS_MS.celebration, tv: STREAM_LEADS_MS.tv, webcam: STREAM_LEADS_MS.webcam };
const LEASE_KEY = 'notif:streams:lease';
/** Longer than any pass: a second process in parallel would only scan in vain. */
const LEASE_TTL_MS = 120_000;
/** From here by `order` stand ordinary TV channels, then webcams (the same tiers as in the site's stream list). */
const TV_FROM = 500;
const WEBCAM_FROM = 1_000;

export interface StreamNotifDeps {
  db(): Promise<RightsQuery>;
  createMany(rows: readonly { subject: string; item: NewNotif }[]): Promise<number>;
  season(): SeasonCtx;
  /** The version of the public chains (one row). */
  version(): Promise<number>;
  /** The catalog events with their corrections. */
  events(): Promise<readonly LiveEvent[]>;
  /** The public chains of these events at `now`. */
  chains(events: readonly LiveEvent[], now: number): Promise<readonly StreamChain[]>;
  countryOf(iso: string, now: number): Promise<LiveCountry | undefined>;
  fast(): Pick<FastStore, 'get' | 'set' | 'setIfAbsent' | 'del' | 'delIfEquals'>;
  holderId: string;
  log: { info(fields: Record<string, unknown>): void };
}

export interface StreamNotifier {
  tick(now: number): Promise<{ result: 'busy' | 'idle' | 'ran'; created: number }>;
}

export function streamClassOf(s: Pick<StreamSource, 'kind' | 'order'>): NotifStreamClass {
  if (s.kind === 'webcam' || s.order >= WEBCAM_FROM) return 'webcam';
  return s.order >= TV_FROM ? 'tv' : 'main';
}

/** The classes of an event that may be told at `now`. */
export function openClasses(e: Pick<LiveEvent, 'eventId' | 'moment' | 'hidden'>, now: number): readonly NotifStreamClass[] {
  if (e.hidden || now > e.moment + STREAM_NOTIF_UNTIL_MS) return [];
  return NOTIF_STREAM_CLASSES.filter((cls) => now >= e.moment - LEAD[cls] || (cls === 'main' && HEADLINE_EVENTS.has(e.eventId)));
}

/** The first stream of each class on air now. */
export function onAir(chain: StreamChain): Map<NotifStreamClass, StreamSource> {
  const out = new Map<NotifStreamClass, StreamSource>();
  for (const s of chain.sources) {
    const cls = streamClassOf(s);
    if (s.isLive && !out.has(cls)) out.set(cls, s);
  }
  return out;
}

/** The city outside the catalog; one without a name in some language is left out: the site refuses such an item whole. */
function cityName(s: StreamSource): NotifStream['city'] {
  const n = s.city?.name;
  return n && n.uk && n.en && n.es && n.fr ? { uk: n.uk, en: n.en, es: n.es, fr: n.fr } : undefined;
}

const doneKey = (key: string): string => `notif:streams:done:${key}`;

export function createStreamNotifier(deps: StreamNotifDeps): StreamNotifier {
  let seen: { version: number; at: number; nextOpening: number } | null = null;

  async function run(now: number): Promise<{ result: 'idle' | 'ran'; created: number }> {
    const version = await deps.version();
    if (seen && seen.version === version && now >= seen.at && now < seen.nextOpening && now - seen.at < RECHECK_MS) return { result: 'idle', created: 0 };
    const events = await deps.events();
    const open = new Map(events.map((e) => [e.eventId, { event: e, classes: openClasses(e, now) }] as const).filter(([, x]) => x.classes.length > 0));
    const season = firstOpenSeason(now, deps.season());
    const due: { event: LiveEvent; cls: NotifStreamClass; source: StreamSource }[] = [];
    if (open.size > 0) {
      for (const chain of await deps.chains([...open.values()].map((x) => x.event), now)) {
        const place = open.get(chain.eventId);
        if (!place) continue;
        for (const [cls, source] of onAir(chain)) if (place.classes.includes(cls)) due.push({ event: place.event, cls, source });
      }
    }
    due.sort((a, b) => NOTIF_STREAM_CLASSES.indexOf(a.cls) - NOTIF_STREAM_CLASSES.indexOf(b.cls) || a.event.moment - b.event.moment);

    let created = 0;
    let told = 0;
    const fast = deps.fast();
    for (const { event, cls, source } of due) {
      const { eventId, moment } = event;
      const key = notifKeys.stream(season, eventId, cls);
      if ((await fast.get(doneKey(key))) !== null) continue;
      const iso = (event.country ?? '').toUpperCase();
      const country = iso ? await deps.countryOf(iso, now) : undefined;
      const flagCode = country?.flagCode || iso;
      if (!flagCode) continue;
      const item: NewNotif = {
        id: key,
        kind: 'live',
        season,
        params: { eventId, flagCode, midnight: moment, stream: { class: cls, ...(cityName(source) ? { city: cityName(source) } : {}) } },
        href: liveHref(country, eventId),
        createdAt: now,
        flag: flagCode,
      };
      created += await notifyScheduled(deps, item, eventId, season, { stream: cls });
      told += 1;
      // Only after the whole scan: a failure in the middle is repeated by the next pass.
      await fast.set(doneKey(key), '1', moment + STREAM_NOTIF_UNTIL_MS - now + RECHECK_MS);
    }
    if (told > 0) deps.log.info({ event: 'notif_streams', told, created });
    const openings = events.filter((e) => !e.hidden).flatMap((e) => Object.values(LEAD).map((lead) => e.moment - lead)).filter((at) => at > now);
    seen = { version, at: now, nextOpening: Math.min(...openings, Number.POSITIVE_INFINITY) };
    return { result: 'ran', created };
  }

  return {
    async tick(now) {
      const fast = deps.fast();
      if (!(await fast.setIfAbsent(LEASE_KEY, deps.holderId, LEASE_TTL_MS))) return { result: 'busy', created: 0 };
      try {
        return await run(now);
      } finally {
        // Only the holder lets the lease go.
        if (fast.delIfEquals) await fast.delIfEquals(LEASE_KEY, deps.holderId).catch(() => false);
        else if ((await fast.get(LEASE_KEY).catch(() => null)) === deps.holderId) await fast.del(LEASE_KEY).catch(() => undefined);
      }
    },
  };
}

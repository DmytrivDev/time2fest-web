/** SPEC-21b: the cities of a country and what each of them shows (owner decision 2026-12-25), over the real schedule and city list. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { autoEvent, suggestEvent, type AutoChannel, type AutoVideo } from '../../src/domain/live/autopilot';
import { cityOfVideo, createCities } from '../../src/domain/live/cities';
import { LIVE_DEFAULTS as cfg, RESERVE_ORDER, TV_ORDER, UNKNOWN_ORDER } from '../../src/domain/live/config';
import { groupOf, placeFor, type PlacedSource, type PlaceRequest } from '../../src/domain/live/placeLimits';
import { bestWaiting, certaintyOf, type Waiting } from '../../src/domain/live/rank';
import { scheduleEvents } from '../helpers/scheduleEvents';

const MIN = 60_000;
const events = scheduleEvents();
const cities = createCities(JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../data/cities-world.json'), 'utf8')));
const ev = (slug: string) => `evt_${slug}_2027`;
const event = (slug: string) => events.find((e) => e.eventId === ev(slug))!;
const live = (title: string, extra: Partial<AutoVideo> = {}): AutoVideo => ({ title, liveBroadcastContent: 'live', scheduledStartTime: null, embeddable: true, privacyStatus: 'public', ...extra });
const cityAt = (title: string, slug: string, channel?: string) => cityOfVideo(cities, [title, channel], event(slug), events);
const suggest = (title: string, slug: string) => suggestEvent(live(title), null, events, event(slug).moment - 20 * MIN, cfg, cities);

describe('the city of a video', () => {
  it('stands at the main event of its country under its own name in four languages', () => {
    expect(suggest('Año Nuevo 2027 Barcelona España EN VIVO', 'madrid')).toBe(ev('madrid'));
    expect(cityAt('Año Nuevo 2027 Barcelona España EN VIVO', 'madrid')).toMatchObject({ key: 'es:barcelona', name: { uk: 'Барселона', en: 'Barcelona', es: 'Barcelona', fr: 'Barcelone' } });
    expect(suggest('Año Nuevo 2027 en Concepción, Chile EN VIVO', 'santiago')).toBe(ev('santiago'));
    expect(cityAt('Año Nuevo 2027 en Concepción, Chile EN VIVO', 'santiago')?.iso).toBe('CL');
  });

  it('is the event’s own for its catalog city and for a show of the whole country; the channel tells it else', () => {
    expect(cityAt('Año Nuevo 2027 Puerta del Sol Madrid', 'madrid')).toBeNull();
    expect(cityAt('Campanadas 2027 España', 'madrid')).toBeNull();
    expect(cityAt('Campanadas 2027', 'madrid', 'Televisión de Valencia')?.key).toBe('es:valencia');
    // The big city, not its district.
    expect(cityAt('Any Nou 2027 Eixample Barcelona', 'madrid')?.key).toBe('es:barcelona');
  });

  it('ordinary words and namesakes are no cities without their country', () => {
    for (const t of ['The Best New Year 2027 party LIVE', 'Nice New Year 2027 countdown LIVE', 'Fiesta Latina Año Nuevo 2027 EN VIVO', 'New Year 2027 Mobile stream LIVE', 'Reading in the New Year 2027 LIVE', 'Split the sky: New Year 2027 LIVE', 'Año Nuevo 2027 Santiago Rosario EN VIVO']) expect(cities.countryOf(t), t).toBeNull();
    expect(cities.countryOf('Réveillon 2027 Marrakech EN DIRECT')).toBe('MA');
    expect(cities.countryOf('Новий рік 2027 Харків наживо')).toBe('UA');
    // Valencia is in Spain and in Venezuela.
    expect(cities.countryOf('Año Nuevo 2027 Valencia')).toBeNull();
    expect(cityAt('Nice 2027 Nouvel An France', 'paris')?.key).toBe('fr:nice');
  });

  it('a listed channel of the country is enough; no list means no extra cities', () => {
    const tv: AutoChannel = { kind: 'tv', state: 'watched', blacklisted: false, eventIds: [ev('madrid')], priority: 4 };
    expect(autoEvent(live('Año Nuevo 2027 Valencia'), tv, events, event('madrid').moment - 20 * MIN, cfg, cities)).toBe(ev('madrid'));
    expect(cityOfVideo(undefined, ['Barcelona'], event('madrid'), events)).toBeNull();
  });
});

describe('the places of a country', () => {
  type Src = PlacedSource & { sourceId: string };
  /** Asks in turn, as the autopilot does, and returns the chain. */
  const chain = (slug: string, start: Src[] = [], o: { byHand?: string[]; now?: number } = {}) => {
    let list = start;
    const group = new Set(groupOf(events, ev(slug)).map((e) => e.eventId));
    const add = (name: string | null, order: number, extra: Partial<PlaceRequest & Src> = {}) => {
      const city = name ? cities.byKey(name) : null;
      if (name && !city) throw new Error(`no city ${name}`);
      const eventId = extra.eventId ?? ev(slug);
      const r = placeFor({ eventId, city, order, platform: extra.platform }, list.filter((s) => group.has(s.eventId)), {
        events,
        byHand: new Set(o.byHand ?? []),
        population: (k) => cities.byKey(k)?.pop ?? 0,
        now: o.now ?? event(slug).moment - 30 * MIN,
        cfg,
      });
      if (!r.ok) return false;
      list = [...list.filter((s) => !r.out.includes(s)), { sourceId: `${name}-${order}-${list.length}`, eventId, order, videoId: 'v', status: 'live', city, platform: 'youtube', ...extra }];
      return true;
    };
    const keys = () => [...new Set(list.map((s) => s.city?.key ?? 'own'))].sort();
    return { add, keys, list: () => list };
  };
  const byName = (iso: string, name: string) => cities.named(name, iso)!.key;

  it('Chile: Santiago and four provincial cities → three cities, the bigger ones before air', () => {
    const c = chain('santiago');
    expect(c.add(null, 0)).toBe(true);
    const towns = ['Concepción', 'Valparaíso', 'Antofagasta', 'Temuco'].map((n) => byName('CL', n));
    expect(new Set(towns).size).toBe(4);
    const took = towns.map((t) => c.add(t, 50));
    expect(took.filter(Boolean)).toHaveLength(2);
    expect(c.keys()).toHaveLength(3);
    expect(c.keys()).toContain('own');
  });

  it('Spain: Madrid, Barcelona and Valencia side by side, a fourth city only when it shows something better', () => {
    const c = chain('madrid');
    expect([c.add(null, 0), c.add('es:barcelona', 100), c.add('es:valencia', TV_ORDER)]).toEqual([true, true, true]);
    expect(c.add('es:malaga', TV_ORDER)).toBe(false);
    expect(c.add('es:malaga', RESERVE_ORDER)).toBe(false);
    expect(c.add('es:malaga', 0)).toBe(true);
    expect(c.keys()).toEqual(['es:barcelona', 'es:malaga', 'own']);
  });

  it('one main, one TV and two webcams of a city', () => {
    const c = chain('madrid');
    expect([c.add(null, 0), c.add(null, 0)]).toEqual([true, false]);
    expect([c.add(null, TV_ORDER), c.add(null, TV_ORDER)]).toEqual([true, false]);
    expect([1, 2, 3].map(() => c.add(null, RESERVE_ORDER))).toEqual([true, true, false]);
    for (const city of ['es:barcelona', 'es:valencia']) for (const order of [0, TV_ORDER, RESERVE_ORDER, RESERVE_ORDER]) expect(c.add(city, order)).toBe(true);
    expect(c.list()).toHaveLength(12);
    // Hidden by the owner: a camera still holds its place, a celebration does not.
    const h = chain('madrid', c.list().map((s) => ({ ...s, hidden: true })));
    expect([h.add(null, RESERVE_ORDER), h.add(null, 0)]).toEqual([false, true]);
  });

  it('an official celebration replaces a stranger, never the other way round', () => {
    const c = chain('madrid');
    expect([c.add(null, UNKNOWN_ORDER), c.add(null, UNKNOWN_ORDER), c.add(null, 0)]).toEqual([true, false, true]);
    expect(c.list().map((s) => s.order)).toEqual([0]);
    expect(c.add(null, UNKNOWN_ORDER)).toBe(false);
  });

  it('the main stream is not swapped around midnight unless it is dead', () => {
    const stranger: Src = { sourceId: 's', eventId: ev('madrid'), order: UNKNOWN_ORDER, videoId: 'v', status: 'live' };
    const m = event('madrid').moment;
    for (const now of [m - 9 * MIN, m, m + 9 * MIN]) expect(chain('madrid', [stranger], { now }).add(null, 0)).toBe(false);
    for (const now of [m - 11 * MIN, m + 11 * MIN]) expect(chain('madrid', [stranger], { now }).add(null, 0)).toBe(true);
    expect(chain('madrid', [{ ...stranger, dead: true }], { now: m }).add(null, 0)).toBe(true);
    // A stranger of another city is not the country's main one.
    const other: Src = { ...stranger, sourceId: 'b', city: { key: 'es:barcelona' }, order: UNKNOWN_ORDER + 1 };
    expect(chain('madrid', [stranger, other], { now: m }).add('es:barcelona', 0)).toBe(true);
  });

  it('what the owner added stays; a listed celebration comes beside it, a stranger does not', () => {
    const own: Src = { sourceId: 'hand', eventId: ev('madrid'), order: UNKNOWN_ORDER, videoId: 'v', status: 'live' };
    const c = chain('madrid', [own], { byHand: ['hand'] });
    expect(c.add(null, UNKNOWN_ORDER)).toBe(false);
    expect(c.add(null, 0)).toBe(true);
    expect(c.list().map((s) => s.sourceId)).toContain('hand');
    expect(c.add(null, 0)).toBe(false);
  });

  it('the United States keep every catalog city and get no other one; a midnight with fewer has room', () => {
    const slugs = groupOf(events, ev('new-york')).map((e) => e.eventId);
    expect(slugs.length).toBeGreaterThan(3);
    const c = chain('new-york');
    for (const eventId of slugs) expect(c.add(null, 0, { eventId })).toBe(true);
    expect(c.add(byName('US', 'Boston'), 0)).toBe(false);
    expect(c.list()).toHaveLength(slugs.length);
  });

  it('Facebook: one per country and midnight, only into an empty main place', () => {
    const c = chain('madrid');
    const fb = { platform: 'facebook' };
    expect([c.add(null, UNKNOWN_ORDER, fb), c.add('es:barcelona', UNKNOWN_ORDER, fb)]).toEqual([true, false]);
    const taken = chain('madrid');
    expect([taken.add(null, UNKNOWN_ORDER), taken.add(null, 0, fb)]).toEqual([true, false]);
  });
});

describe('the rank of strangers', () => {
  const w = (videoId: string, x: Partial<Waiting> = {}): Waiting => ({ videoId, channelId: `c-${videoId}`, covered: false, city: null, viewers: null, certainty: 1, startedAt: null, ...x });
  const best = (list: Waiting[], n = 10, there: string[] = []) => bestWaiting(list, new Set(there), n).map((x) => x.videoId);
  it('more people, then a surer title, then the earlier start; one per channel', () => {
    expect(best([w('late', { startedAt: 2 }), w('early', { startedAt: 1 }), w('sure', { certainty: 3 }), w('many', { viewers: 9 })])).toEqual(['many', 'sure', 'early', 'late']);
    expect(best([w('a', { channelId: 'x', viewers: 1 }), w('b', { channelId: 'x', viewers: 5 })])).toEqual(['b']);
    expect(best([w('a', { channelId: 'x' }), w('b')], 10, ['x'])).toEqual(['b']);
    expect(best([w('n1', { channelId: null }), w('n2', { channelId: null })])).toHaveLength(2);
  });
  it('the only stream of another city is not hidden behind ten of the capital', () => {
    const many = Array.from({ length: 12 }, (_, i) => w(`m${String(i).padStart(2, '0')}`, { viewers: 100 - i }));
    const list = [...many, w('bcn', { city: { key: 'es:barcelona', pop: 1 }, viewers: 1 })];
    expect(best(list).slice(0, 2)).toEqual(['m00', 'bcn']);
    expect(best(list)).toHaveLength(10);
  });
  it('the place of a title: city, country, flag', () => {
    const at = (t: string) => certaintyOf(t, ev('dakar'), null);
    expect([at('Réveillon Dakar'), at('Nouvel An Sénégal'), at('Bonne année 🇸🇳')]).toEqual([3, 1, 0]);
  });
});

/**
 * The cities of the world outside the catalog (SPEC-21b), ring 1 — pure over `data/cities-world.json` (Wikidata, CC0). A
 * place shows up to three cities, so a stream of Concepción stands beside the one of Santiago, under its own name.
 *
 * City names are full of ordinary words (Best, Most, Latina) and namesakes (Valencia, Santiago): a name counts only inside
 * a country known from something else. Alone it counts for a big city whose name no other country has.
 */
import { citySlugOf, eventsNamed, KATAKANA, keyOf, plain, UNSPACED, words, type PlaceEvent } from './places';

export interface CityName {
  uk: string;
  en: string;
  es: string;
  fr: string;
}

/** `key`: the country and the English name, `es:barcelona`. */
export interface City {
  key: string;
  iso: string;
  name: CityName;
  pop: number;
}

export interface Cities {
  /** The city of `iso` a text names: whole words, the longest name; of several the biggest (a district gives way). */
  named(text: string, iso: string): City | null;
  /** The country of a big city with a name of its own, when the text names one. */
  countryOf(text: string): string | null;
  byKey(key: string): City | null;
}

interface CountryIndex {
  spaced: Map<string, City>;
  unspaced: [string, City][];
}

/** Ordinary words of titles: never a city. */
const COMMON = new Set([
  'best', 'latina', 'most', 'male', 'union', 'orange', 'mobile', 'mary', 'martin', 'independencia', 'libertad', 'progreso', 'hit', 'derby', 'tours', 'reading', 'sale', 'bath', 'show', 'live', 'canal', 'central', 'centro', 'centre', 'center',
  'natal', 'navidad', 'noel', 'nova', 'gala', 'fiesta', 'plaza', 'america', 'europa', 'india', 'global', 'nacional', 'national', 'sport', 'sports', 'stars', 'music', 'radio', 'media', 'studio', 'city', 'ciudad', 'capital', 'beach',
]);
/** The few names of two and three letters that are cities to everybody. */
const SHORT = new Set(['fez', 'ufa', 'уфа', 'osh', 'ош', 'jos', 'hue']);
/** Big cities whose bare name is a person, a word or a better known place elsewhere. */
const NOT_ALONE = new Set(['canton', 'clyde', 'viana', 'serra', 'belas', 'abasto', 'colonia', 'laval', 'surrey', 'somerset', 'florence', 'batman', 'pasto', 'tarso', 'salta', 'lemba', 'orlando', 'tanza', 'tanke', 'beira', 'pereira', 'cuenca', 'durango', 'sucre', 'damas', 'patan', 'amara', 'minna', 'mitte', 'hilla', 'sakai', 'tamale', 'madras', 'surate', 'contagem', 'silang', 'rosario', 'essen', 'austin', 'houston', 'alexandria', 'guadalupe', 'victoria', 'aurora', 'salvador', 'santiago', 'concepcion', 'mercedes', 'florida', 'georgia', 'jackson', 'regina', 'surat', 'medina', 'mecca', 'nice', 'split', 'jordan', 'bari', 'natal', 'santos', 'campinas']);
const ALONE_FROM = 300_000;
const ALONE_LETTERS = 5;

const slug = (s: string): string => plain(s).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
const nameKey = (name: string): string => keyOf(words(name));

function usable(name: string): boolean {
  const p = plain(name).trim();
  if (UNSPACED.test(p)) return p.length >= 2;
  return !COMMON.has(p) && (p.length > 3 || SHORT.has(p));
}

type RawCity = { name: CityName; pop: number; names?: readonly string[] };

export function createCities(raw: unknown): Cities {
  const countries = (raw as { countries: Readonly<Record<string, readonly RawCity[]>> }).countries;
  const indexes = new Map<string, CountryIndex>();
  const keys = new Map<string, City>();
  /** Name → its country; `null` = several countries have it. */
  const owner = new Map<string, string | null>();
  const big = new Map<string, City>();

  for (const [iso, list] of Object.entries(countries)) {
    const index: CountryIndex = { spaced: new Map(), unspaced: [] };
    for (const c of [...list].sort((a, b) => b.pop - a.pop)) {
      const city: City = { key: `${iso.toLowerCase()}:${slug(c.name.en)}`, iso, name: { uk: c.name.uk, en: c.name.en, es: c.name.es, fr: c.name.fr }, pop: c.pop };
      if (!keys.has(city.key)) keys.set(city.key, city);
      for (const name of new Set([...Object.values(city.name), ...(c.names ?? [])])) {
        if (!usable(name)) continue;
        const p = plain(name);
        const k = UNSPACED.test(p) ? p : nameKey(name);
        if (!k) continue;
        const have = owner.get(k);
        owner.set(k, have === undefined || have === iso ? iso : null);
        if (p === k && UNSPACED.test(p)) index.unspaced.push([p, city]);
        else if (!index.spaced.has(k)) index.spaced.set(k, city);
        if (c.pop >= ALONE_FROM && !UNSPACED.test(p) && p.length >= ALONE_LETTERS && !NOT_ALONE.has(p) && !big.has(k)) big.set(k, city);
      }
    }
    index.unspaced.sort((a, b) => b[0].length - a[0].length);
    indexes.set(iso, index);
  }

  /** Every city of the text by `get`, the longest name at each word. */
  function* spacedIn(text: string, get: (key: string) => City | undefined): Generator<City> {
    const ws = words(text);
    for (let i = 0; i < ws.length; ) {
      let step = 1;
      for (let n = Math.min(5, ws.length - i); n > 0; n--) {
        const hit = get(keyOf(ws.slice(i, i + n)));
        if (!hit) continue;
        yield hit;
        step = n;
        break;
      }
      i += step;
    }
  }

  return {
    named(text, iso) {
      const index = indexes.get(iso);
      if (!index) return null;
      const found = [...spacedIn(text, (k) => index.spaced.get(k))];
      const p = plain(text);
      if (UNSPACED.test(p)) {
        for (const [name, city] of index.unspaced) {
          const at = p.indexOf(name);
          if (at >= 0 && !(KATAKANA.test(name) && KATAKANA.test(`${p[at - 1] ?? ''}${p[at + name.length] ?? ''}`))) found.push(city);
        }
      }
      return found.sort((a, b) => b.pop - a.pop)[0] ?? null;
    },
    countryOf(text) {
      const found = new Set([...spacedIn(text, (k) => (owner.get(k) ? big.get(k) : undefined))].map((c) => c.iso));
      return found.size === 1 ? ([...found][0] as string) : null;
    },
    byKey: (key) => keys.get(key) ?? null,
  };
}

/**
 * The city of a video that stands at `event`: one of its country outside the catalog, named in the title, else in the
 * channel's name. `null` = the event's own city: a title that names it, or a show of the whole country.
 */
export function cityOfVideo(cities: Cities | undefined, texts: readonly (string | null | undefined)[], event: PlaceEvent, events: readonly PlaceEvent[]): City | null {
  if (!cities || !event.country) return null;
  const own = events.filter((e) => e.country === event.country);
  for (const text of texts) {
    if (!text) continue;
    if (eventsNamed(text, own).length) return null;
    const city = cities.named(text, event.country);
    if (city) return isCatalogCity(city, own) ? null : city;
  }
  return null;
}

/** Do the texts say nothing about the place inside the country: neither a city of the catalog nor another one? */
export function cityMissing(cities: Cities | undefined, texts: readonly (string | null | undefined)[], event: PlaceEvent, events: readonly PlaceEvent[]): boolean {
  const own = events.filter((e) => e.country === event.country);
  return texts.every((t) => !t || (!eventsNamed(t, own).length && !cities?.named(t, event.country ?? '')));
}

/** The city a judge read off the picture, by its whole name: of the event's country and outside the catalog, else `null`. */
export function cityByName(cities: Cities | undefined, name: string, event: PlaceEvent, events: readonly PlaceEvent[]): City | null {
  if (!cities || !event.country) return null;
  const city = cities.named(name, event.country);
  if (!city || !Object.values(city.name).some((n) => slug(n) === slug(name))) return null;
  return isCatalogCity(city, events.filter((e) => e.country === event.country)) ? null : city;
}

/** The catalog has the city under one of its names. */
export function isCatalogCity(city: City, own: readonly PlaceEvent[]): boolean {
  const names = Object.values(city.name).join(' | ');
  return eventsNamed(names, own).length > 0 || own.some((e) => citySlugOf(e.eventId) === city.key.slice(3));
}

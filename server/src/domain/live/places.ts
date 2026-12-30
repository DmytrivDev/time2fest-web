/**
 * The place a video title names (SPEC-21b), ring 1 — pure: our cities, other big cities (the event of their country and
 * clock) and countries by name in the main languages or by flag. Names that are also ordinary words, people, US states or
 * other places are left out (`NOT_A_COUNTRY`) or swallowed by a longer phrase (`OTHER_PLACES`): a missed title waits, a
 * wrong one would show the wrong country.
 */
import type { LiveEvent } from './moment';

/** One case and no accents, the same for titles and words (Hangul stays composed). */
export const plain = (s: string): string =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f’'`]/g, '')
    .normalize('NFC')
    .toLowerCase();

const LATIN = /^[\p{Script=Latin}\p{N} .&-]+$/u;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Latin words match whole; other scripts match by stem (cases) or have no spaces. */
export const pattern = (words: readonly string[], flags = 'u'): RegExp => {
  const parts = words.map((w) => {
    const p = plain(w);
    return LATIN.test(p) ? `(?<![\\p{L}\\p{N}])${escape(p)}(?![\\p{L}\\p{N}])` : escape(p);
  });
  return new RegExp(parts.join('|'), flags);
};

// ---- our cities ----

/** City slugs that are ordinary words, people or better known places elsewhere: only their aliases count. */
const AMBIGUOUS = new Set([
  'christmas', 'easter', 'midway', 'south-georgia', 'victoria-sc', 'george-town', 'georgetown', 'canary', 'norfolk', 'plymouth', 'stanley', 'jersey', 'hamilton', 'saint-denis', 'san-jose-cr',
  'st-johns', 'st-johns-ag', 'gambier', 'marigot', 'kingston', 'phoenix', 'thule', 'san-juan',
]);
/** Other names of a city people put into a title (the slug itself is always one). */
const ALIASES: Readonly<Record<string, readonly string[]>> = {
  'new-york': ['times square', 'nyc', 'nueva york', 'nova york'],
  'rio-de-janeiro': ['copacabana', 'rio'],
  london: ['big ben', 'london eye', 'londres', 'лондон', 'canary wharf'],
  paris: ['champs elysees', 'arc de triomphe', 'eiffel', 'париж'],
  dubai: ['burj khalifa', 'دبي', 'дубай'],
  sydney: ['sydney harbour', 'opera house', '雪梨', 'сидней', 'сідней'],
  auckland: ['sky tower', 'skycity'],
  'hong-kong': ['香港', 'victoria harbour'],
  taipei: ['台北', '臺北'],
  tokyo: ['東京', 'shibuya', 'odaiba'],
  seoul: ['서울', 'bosingak', '보신각'],
  singapore: ['marina bay', '新加坡'],
  bangkok: ['iconsiam', 'กรุงเทพ'],
  berlin: ['brandenburger tor', 'brandenburg gate'],
  madrid: ['puerta del sol'],
  rome: ['roma', 'circo massimo'],
  lisbon: ['lisboa'],
  vienna: ['wien'],
  prague: ['praha'],
  warsaw: ['warszawa'],
  athens: ['αθηνα', 'syntagma', 'acropolis'],
  istanbul: ['taksim'],
  moscow: ['москв', 'red square'],
  kyiv: ['kiev', 'київ', 'києв'],
  'mexico-city': ['cdmx', 'ciudad de mexico'],
  'new-delhi': ['delhi'],
  'las-vegas': ['vegas'],
  'los-angeles': ['grand park'],
  honolulu: ['waikiki', 'hawaii'],
  'cape-town': ['kaapstad', 'кейптаун'],
  'kuala-lumpur': ['petronas', 'klcc'],
  'ho-chi-minh': ['saigon', 'sai gon', 'hcm', 'tp hcm', 'tphcm'],
  copenhagen: ['kobenhavn'],
  reykjavik: ['iceland'],
  canary: ['canary islands', 'islas canarias', 'canarias', 'gran canaria', 'tenerife', 'las palmas'],
  azores: ['acores', 'ponta delgada'],
  norfolk: ['norfolk island'],
  easter: ['easter island', 'isla de pascua', 'rapa nui'],
  christmas: ['christmas island'],
  'san-jose-cr': ['san jose costa rica'],
  'san-juan': ['san juan puerto rico', 'viejo san juan', 'old san juan'],
  'st-johns': ['st johns newfoundland', 'newfoundland'],
  'st-johns-ag': ['antigua and barbuda'],
  kingston: ['kingston jamaica'],
  phoenix: ['phoenix arizona', 'phoenix az', 'downtown phoenix'],
  hamilton: ['hamilton bermuda'],
  jersey: ['st helier'],
  'george-town': ['grand cayman'],
  georgetown: ['georgetown guyana'],
  'saint-denis': ['saint denis de la reunion'],
  bucharest: ['bucuresti'],
  belgrade: ['beograd', 'београд'],
  brussels: ['bruxelles', 'brussel'],
  algiers: ['alger'],
  cairo: ['القاهرة', 'el cairo'],
  beirut: ['بيروت', 'beyrouth'],
  almaty: ['алматы'],
  tbilisi: ['თბილის', 'тбилиси', 'тбілісі'],
  yerevan: ['ереван', 'երևան'],
  baku: ['baki', 'баку'],
  minsk: ['минск'],
  chisinau: ['кишинев'],
  tallinn: ['таллин'],
  havana: ['la habana'],
};
/** The same name somewhere else: cut out before the cities are looked for. */
const OTHER_CITIES = pattern(
  [
    'santiago de compostela', 'santiago de cuba', 'santiago de los caballeros', 'santiago de cali', 'athens georgia', 'athens ga', 'rome georgia', 'rome ga', 'paris texas', 'paris tx', 'paris las vegas', 'london ontario', 'london kentucky',
    'dublin ohio', 'melbourne florida', 'melbourne fl', 'moscow idaho', 'lima ohio', 'perth ontario', 'panama city beach', 'panama city florida', 'new london', 'east london', 'little havana', 'rio grande', 'rio rancho', 'rio negro',
    'st helena california', 'san salvador de jujuy', 'la paz baja california', 'la paz bcs', 'washington state', 'vancouver washington', 'vancouver wa',
  ],
  'gu',
);

/** Big cities outside the catalog: the event with the same clock in their country. */
const NEAR: Readonly<Record<string, readonly string[]>> = {
  london: ['edinburgh', 'glasgow', 'manchester', 'liverpool', 'cardiff', 'belfast', 'единбург'],
  madrid: ['barcelona', 'sevilla', 'bilbao', 'zaragoza', 'malaga'],
  berlin: ['munich', 'munchen', 'hamburg', 'koln', 'cologne', 'frankfurt'],
  rome: ['milano', 'milan', 'napoli', 'torino', 'venezia', 'palermo'],
  paris: ['marseille', 'lyon', 'strasbourg', 'toulouse'],
  lisbon: ['madeira', 'funchal'],
  'rio-de-janeiro': ['sao paulo', 'avenida paulista', 'fortaleza', 'florianopolis', 'balneario camboriu', 'recife', 'salvador bahia', 'porto alegre', 'belo horizonte'],
  tokyo: ['osaka', '大阪', 'sapporo', '札幌', 'kyoto'],
  seoul: ['busan', '부산'],
  beijing: ['shanghai', '上海', 'guangzhou', '广州', 'shenzhen', '深圳'],
  taipei: ['高雄', 'kaohsiung', '台中', '台南'],
  'new-delhi': ['mumbai', 'bengaluru', 'bangalore', 'kolkata', 'chennai', 'hyderabad'],
  bangkok: ['pattaya', 'phuket', 'chiang mai', 'พัทยา', 'ภูเก็ต', 'เชียงใหม่'],
  'ho-chi-minh': ['hanoi', 'ha noi', 'da nang'],
  jakarta: ['bandung', 'surabaya', 'yogyakarta'],
  makassar: ['bali', 'denpasar'],
  manila: ['cebu', 'davao'],
  dubai: ['abu dhabi', 'ras al khaimah', 'sharjah', 'أبوظبي'],
  istanbul: ['ankara', 'izmir', 'antalya'],
  moscow: ['saint petersburg', 'санкт петербург'],
  kyiv: ['lviv', 'львів', 'львов', 'odesa', 'одес', 'харків', 'дніпр'],
  warsaw: ['krakow', 'gdansk', 'wroclaw', 'zakopane', 'poznan', 'katowice'],
  'cape-town': ['johannesburg', 'joburg', 'durban'],
  lagos: ['abuja', 'port harcourt'],
  toronto: ['montreal', 'ottawa', 'niagara falls'],
  'new-york': ['philadelphia', 'atlanta', 'orlando'],
  chicago: ['houston', 'new orleans', 'san antonio'],
  'los-angeles': ['san francisco', 'san diego'],
  'mexico-city': ['guadalajara', 'monterrey'],
  bogota: ['medellin', 'cartagena de indias'],
  guayaquil: ['quito'],
};

/** `evt_las-vegas_2027` → `las-vegas`. */
export const citySlugOf = (eventId: string): string => {
  const slug = eventId.replace(/^evt_/, '').replace(/_[^_]*$/, '');
  return MOVED[slug] ?? slug;
};
/** Events whose place moved to another city and kept the old key (stamps and streams hang on it): South Africa, 30.12.2026. */
const MOVED: Record<string, string> = { johannesburg: 'cape-town' };

const patterns = new Map<string, RegExp | null>();
function cached(key: string, list: () => readonly string[]): RegExp | null {
  let p = patterns.get(key);
  if (p === undefined) {
    const names = list();
    p = names.length ? pattern(names) : null;
    patterns.set(key, p);
  }
  return p;
}
const cityPattern = (slug: string) => cached(slug, () => [...(AMBIGUOUS.has(slug) ? [] : [slug.replace(/-/g, ' ')]), ...(ALIASES[slug] ?? [])]);
const nearPattern = (slug: string) => cached(`near:${slug}`, () => NEAR[slug] ?? []);

export type PlaceEvent = Pick<LiveEvent, 'eventId' | 'zoneId' | 'moment' | 'hidden' | 'country' | 'main'>;

/** The text the cities are looked for in: words only («Paris, Texas»), the same names elsewhere are gone. */
const cityText = (title: string): string => plain(title).replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').replace(OTHER_CITIES, ' | ');

/** The events whose city the title names. */
export function eventsNamed<E extends PlaceEvent>(title: string, events: readonly E[]): E[] {
  const t = cityText(title);
  return events.filter((e) => cityPattern(citySlugOf(e.eventId))?.test(t));
}

/** Is the text one of the big cities we know to keep the clock of this event? */
export const nearNamed = (text: string, event: Pick<PlaceEvent, 'eventId'>): boolean => nearPattern(citySlugOf(event.eventId))?.test(cityText(text)) ?? false;

// ---- countries ----

const LANGUAGES = [
  'en', 'fr', 'es', 'pt', 'de', 'it', 'ar', 'ru', 'uk', 'pl', 'tr', 'nl', 'id', 'vi', 'th', 'hi', 'zh-Hans', 'zh-Hant', 'ja', 'ko', 'ro', 'el', 'cs', 'hu', 'sv', 'da', 'nb', 'fi', 'bg', 'hr', 'sr', 'sr-Latn', 'sk', 'sl', 'fa', 'he',
];

/** Other names of a country, and the forms its own people write in a title. */
const COUNTRY_ALIASES: Readonly<Record<string, readonly string[]>> = {
  AE: ['uae', 'u a e', 'الإمارات'],
  AL: ['shqiperi', 'shqiperia'],
  BA: ['bosnia', 'bosna', 'bosni', 'bosnie', 'bosnien'],
  BY: ['белоруссия', 'білорусія'],
  CD: ['dr congo', 'drc', 'rdc', 'rd congo', 'congo kinshasa', 'democratic republic of the congo', 'democratic republic of congo', 'republique democratique du congo'],
  CG: ['congo brazzaville', 'republic of the congo', 'republic of congo', 'republique du congo'],
  CI: ['ivory coast', 'cote d ivoire'],
  CV: ['cape verde', 'cap vert'],
  CZ: ['czech republic', 'cesku', 'ceske republice', 'ceska republika', 'чехия', 'чехія'],
  DO: ['republica dominicana', 'dominican republic', 'доминикана', 'домінікана'],
  EE: ['eestis'],
  FI: ['suomessa'],
  GB: ['uk', 'england', 'scotland', 'wales', 'great britain', 'britain', 'northern ireland', 'angleterre', 'inglaterra', 'inghilterra', 'grande bretagne', 'gran bretana', 'gra bretanha', 'ecosse', 'escocia', 'schottland', 'англия', 'англія', 'британия', 'британія', '英国', '英國', 'イギリス', '영국'],
  HK: ['hong kong', '香港', 'гонконг'],
  HR: ['hrvatskoj', 'hrvatske'],
  HU: ['magyarorszagon'],
  KN: ['st kitts and nevis', 'st kitts'],
  KR: ['korea', 'coree', 'corea', '한국', '대한민국', '韓国', '韩国', '韓國'],
  LC: ['st lucia'],
  LT: ['lietuvoje'],
  LV: ['latvija'],
  ME: ['crna gora', 'crnoj gori'],
  MK: ['north macedonia', 'makedonija', 'македонија', 'македония', 'македонія'],
  MM: ['burma', 'พม่า'],
  MO: ['macau', 'macao', '澳門', '澳门'],
  NL: ['holland', 'holanda', 'olanda', 'голландия', 'голландія', 'オランダ'],
  PL: ['polsce'],
  PS: ['palestine', 'palestina', 'فلسطين'],
  RE: ['ile de la reunion', 'reunion island', 'la reunion 974'],
  RO: ['romaniei'],
  RS: ['srbiji', 'србији'],
  SI: ['sloveniji'],
  SK: ['slovensku'],
  ST: ['sao tome'],
  SZ: ['swaziland'],
  TH: ['ไทย', 'ประเทศไทย'],
  TL: ['east timor', 'timor leste'],
  TR: ['turkiye', 'turkiyede'],
  US: ['usa', 'eeuu', 'сша', '미국', '美国', '美國', 'アメリカ', '米国'],
  VC: ['st vincent and the grenadines'],
  VI: ['us virgin islands'],
  VN: ['viet nam'],
  XK: ['kosova', 'kosove', 'kosoves'],
};
/**
 * Names that are not taken alone, in any language: other words, people, sports shirts, US states, other cities
 * (Granada, Salvador, Santa Lucia), or a name two countries share.
 */
const NOT_A_COUNTRY = new Set(
  [
    'georgia', 'georgie', 'jordan', 'chad', 'cad', 'czad', 'turkey', 'jersey', 'джерси', 'джерсі', 'reunion', 'la reunion', 'island', 'congo', 'kongo', 'конго', 'dominique', 'dominika', 'доминика', 'домініка',
    'granada', 'grenade', 'maurice', 'mauricio', 'salvador', 'santa lucia', 'gana', 'kenia', 'kuba', 'filipina', 'palau', 'montserrat', 'saint martin', 'san martin', 'macedonia', 'makedonia', 'μακεδονια',
    'мали', 'малі', 'того', 'чад', 'مالي', 'عمان', 'بنين', 'माली', '말리', '가나', '오만', '수단', '이란', '피지', '인도', '차드', '토고', '马里', '馬里', 'มาลี', 'ชาด', 'マリ', 'チリ',
    'viro', 'sili', 'chili', 'indie', 'gine', 'gaana', 'moris', 'karadag', 'somali', 'norfolk', 'nijar', 'самоа', 'сомали', 'сомалі', '저지', '니우', '조지아', 'פרו', 'מאלי', 'غنا', 'مالی', 'بنین', 'هند', '海地', '東加', '馬利',
    'جورجيا', 'जॉर्जिया', 'ジョージア', '喬治亞', '乔治亚', 'จอร์เจีย', 'גאורגיה', 'γεωργια',
  ].map((s) => words(s).join(' ')),
);
/** Longer names that hold the name of a country and are not it. */
const OTHER_PLACES = [
  'new mexico', 'gulf of mexico', 'mexico beach', 'niger state', 'niger delta', 'south georgia', 'little india', 'little italy', 'panama city beach', 'panama city florida', 'monaco di baviera', 'new england', 'new south wales', 'prince of wales',
  'chile drop', 'chile pepper', 'green chile', 'red chile', 'armenia quindio', 'armenia colombia', 'lebanon tennessee', 'lebanon pennsylvania', 'lebanon ohio', 'peru indiana', 'peru illinois', 'jamaica queens', 'jamaica plain', 'air india', 'bank of china',
  '中国新年', '中國新年', '印度洋', '马里兰', '马里奥', '内蒙古', '內蒙古',
];

export function words(s: string): string[] {
  return plain(s.replace(/[’'`ʼ]/g, ' ')).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}
/** Scripts written without spaces: names are found inside the text. */
export const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
export const KATAKANA = /[\p{Script=Katakana}ー]/u;
const CYRILLIC = /^\p{Script=Cyrillic}+$/u;
const GREEK = /^\p{Script=Greek}+$/u;
const HANGUL = /^\p{Script=Hangul}+$/u;

/** A word without its case ending; `~` marks a cut word, so a short other word never equals it. */
export function stem(w: string): string {
  if (HANGUL.test(w)) return w.length > 2 ? w.replace(/(?:에서|에|의|은|는)$/u, '') : w;
  if (w.length < 5) return w;
  if (CYRILLIC.test(w)) return `${w.replace(/(?:ая|ой|ою|ую|ей|ею|єю|ої|ій)$|[аяоеєиіїыуюьй]$/u, '')}~`;
  if (GREEK.test(w)) return `${w.replace(/[ςν]$/u, '')}~`;
  return w;
}
export const keyOf = (ws: readonly string[]): string => ws.map(stem).join(' ');
const MAX_WORDS = 8;
/** Arabic and Hebrew join «in», «and», «to» to the name. */
const JOINED: readonly (readonly [RegExp, readonly string[]])[] = [
  [/^\p{Script=Arabic}+$/u, ['و', 'ب', 'ل', 'ف']],
  [/^\p{Script=Hebrew}+$/u, ['ב', 'ל', 'ו', 'מ', 'ה']],
];

interface CountryIndex {
  /** Spaced scripts: the stemmed words of a name → countries (empty = another place, swallowed). */
  spaced: Map<string, Set<string>>;
  /** Unspaced scripts, longest first. */
  unspaced: [name: string, iso: string][];
}

/** The main language of a country, with its script. */
function ownLanguage(iso: string): string | null {
  const l = new Intl.Locale(`und-${iso}`).maximize();
  return l.language === 'und' ? null : `${l.language}${l.script ? `-${l.script}` : ''}`;
}

function buildIndex(countries: readonly string[]): CountryIndex {
  const spaced = new Map<string, Set<string>>();
  const unspaced = new Map<string, string>();
  const add = (raw: string, iso: string, alias: boolean) => {
    const ws = words(raw);
    const joined = ws.join(' ');
    if (!joined || (!alias && NOT_A_COUNTRY.has(joined))) return;
    if (UNSPACED.test(joined)) {
      const name = ws.join('');
      if (name.length >= 2) unspaced.set(name, iso);
      return;
    }
    // «Ý», «Úc», «Bỉ» and other very short Latin names are words elsewhere.
    if (!alias && /^\p{Script=Latin}+$/u.test(ws.join('')) && ws.join('').length < 4) return;
    const put = (key: string) => {
      const set = spaced.get(key) ?? new Set<string>();
      if (iso) set.add(iso);
      spaced.set(key, set);
    };
    put(keyOf(ws));
    const [first = '', ...rest] = ws;
    if (rest.length === 0 && first.length === 4 && CYRILLIC.test(first) && !/[аяоеєиіїыуюьй]$/u.test(first)) put(`${first}~`);
    for (const [script, prefixes] of JOINED) {
      if (!script.test(first)) continue;
      for (const p of prefixes) put(keyOf([`${p}${first}`, ...rest]));
      if (first.startsWith('ال')) put(keyOf([`لل${first.slice(2)}`, ...rest]));
    }
  };
  const names = new Map<string, Intl.DisplayNames | null>();
  const namesIn = (lang: string) => {
    let d = names.get(lang);
    if (d === undefined) {
      d = Intl.DisplayNames.supportedLocalesOf([lang]).length ? new Intl.DisplayNames([lang], { type: 'region', fallback: 'none' }) : null;
      names.set(lang, d);
    }
    return d;
  };
  for (const iso of countries) {
    const own = ownLanguage(iso);
    for (const lang of own ? [...LANGUAGES, own] : LANGUAGES) {
      const name = namesIn(lang)?.of(iso);
      if (!name) continue;
      add(name, iso, false);
      // «Myanmar (Burma)» also without the brackets, «Trinidad & Tobago» also with «and».
      const bare = name.replace(/[(（].*?[)）]/g, ' ');
      if (bare !== name) add(bare, iso, false);
      if (name.includes('&')) add(name.replace(/&/g, ' and '), iso, false);
    }
    for (const a of COUNTRY_ALIASES[iso] ?? []) add(a, iso, true);
  }
  for (const other of OTHER_PLACES) add(other, '', true);
  return { spaced, unspaced: [...unspaced].sort((a, b) => b[0].length - a[0].length) };
}

/** Codes Intl knows that are no country, or are an old code of one. */
const NOT_COUNTRIES = new Set(['AC', 'AN', 'BU', 'CP', 'CQ', 'CS', 'DD', 'DG', 'DY', 'EA', 'EU', 'EZ', 'FX', 'HV', 'IC', 'NH', 'NT', 'QO', 'QU', 'RH', 'SU', 'TA', 'TP', 'UK', 'UN', 'VD', 'XA', 'XB', 'YD', 'YU', 'ZR', 'ZZ']);
/** Every country there is: the index is the same whatever the catalog holds. */
function allCountries(): string[] {
  const en = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
  const out: string[] = [];
  for (let a = 65; a <= 90; a++) {
    for (let b = 65; b <= 90; b++) {
      const iso = String.fromCharCode(a, b);
      if (!NOT_COUNTRIES.has(iso) && en.of(iso)) out.push(iso);
    }
  }
  return out;
}

let index: CountryIndex | null = null;
const FLAG = /[\u{1F1E6}-\u{1F1FF}]{2}/gu;
/** England, Scotland and Wales have flags of their own. */
const BRITISH_FLAG = /\u{1F3F4}\u{E0067}\u{E0062}/u;

/** The countries a title names, by flag or by name (ISO codes); the longest name wins, so Equatorial Guinea is not Guinea. */
export function countriesNamed(title: string): Set<string> {
  index ??= buildIndex(allCountries());
  const found = new Set<string>();
  for (const [flag] of title.matchAll(FLAG)) {
    found.add([...flag].map((c) => String.fromCharCode((c.codePointAt(0) as number) - 0x1f1e6 + 65)).join(''));
  }
  if (BRITISH_FLAG.test(title)) found.add('GB');

  const ws = words(title).map(stem);
  for (let i = 0; i < ws.length; ) {
    let step = 1;
    for (let n = Math.min(MAX_WORDS, ws.length - i); n > 0; n--) {
      const hit = index.spaced.get(ws.slice(i, i + n).join(' '));
      if (!hit) continue;
      for (const iso of hit) found.add(iso);
      step = n;
      break;
    }
    i += step;
  }

  let text = plain(title);
  if (UNSPACED.test(text)) {
    for (const [name, iso] of index.unspaced) {
      const kana = KATAKANA.test(name);
      for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
        const beside = `${text[at - 1] ?? ''}${text[at + name.length] ?? ''}`;
        if (kana && KATAKANA.test(beside)) continue;
        if (iso) found.add(iso);
        text = `${text.slice(0, at)}${' '.repeat(name.length)}${text.slice(at + name.length)}`;
      }
    }
  }
  return found;
}

const NO_FLAGS = /[\u{1F1E6}-\u{1F1FF}\u{1F3F4}\u{E0060}-\u{E007F}]/gu;

/** How surely a title names the place of an event: 3 its city, 2 a neighbour city, 1 the country, 0 a flag or nothing. */
export function titlePlace(title: string, eventId: string): number {
  const t = cityText(title);
  const slug = citySlugOf(eventId);
  if (cityPattern(slug)?.test(t)) return 3;
  if (nearPattern(slug)?.test(t)) return 2;
  return countriesNamed(title.replace(NO_FLAGS, ' ')).size ? 1 : 0;
}

const TWIN = /-(cr|ag|sc)$/;
/** The name of an event's city to search by; `null` = the bare name is another, better known place. */
export function cityToSearch(eventId: string): string | null {
  const slug = citySlugOf(eventId);
  const name = AMBIGUOUS.has(slug) ? ALIASES[slug]?.[0] : slug.replace(TWIN, '').replace(/-/g, ' ');
  return name?.replace(/(^| )\p{L}/gu, (c) => c.toUpperCase()) ?? null;
}

// ---- a title → events ----

export interface NamedPlaces<E> {
  events: E[];
  /** `city` = a city of ours; `near` = another big city; `country` = only the country; `none` = no place we know. */
  by: 'city' | 'near' | 'country' | 'none';
}

/** So many places in one title are a digest of the world. */
const DIGEST_FROM = 4;

/**
 * The events of the place a title names. A city beats its country; a city that is not in the named country is another
 * city of that name, so the country counts. Four and more countries or cities are no place at all (`digest`).
 */
export function placesNamed<E extends PlaceEvent>(title: string, events: readonly E[]): NamedPlaces<E> & { digest: boolean } {
  const countries = countriesNamed(title);
  const cities = eventsNamed(title, events);
  if (countries.size >= DIGEST_FROM || new Set(cities.map((e) => e.country ?? e.eventId)).size >= DIGEST_FROM) return { events: [], by: 'none', digest: true };
  const agree = (list: readonly E[]) => (countries.size ? list.filter((e) => e.country === undefined || countries.has(e.country)) : [...list]);
  const own = agree(cities);
  if (own.length) return { events: own, by: 'city', digest: false };
  const t = cityText(title);
  const near = agree(events.filter((e) => nearPattern(citySlugOf(e.eventId))?.test(t)));
  if (near.length) return { events: near, by: 'near', digest: false };
  if (countries.size) return { events: events.filter((e) => e.country !== undefined && countries.has(e.country)), by: 'country', digest: false };
  return { events: [], by: 'none', digest: false };
}

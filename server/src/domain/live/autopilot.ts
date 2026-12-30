/**
 * The autopilot of the stream sources (SPEC-21b), ring 1 — pure: which found video may be published without the owner,
 * and for which event. Time and configuration are parameters.
 *
 * A video of a watched channel is published by itself only when ALL of this holds:
 * - it is public, embeddable and `upcoming` or `live` now;
 * - its title says it is about the New Year (`isNewYearTitle`) and is not a repeat, a sign-language twin or a digest;
 * - its place is certain: exactly one event of the city or country named in the title fits the time, or no place is
 *   named and one event of the channel's own place (`eventIds`) does;
 * - a TV channel (`kind: tv`) also names the celebration itself, not only the date (`needsLook`): «Gold price | New Year» is news;
 * - the time fits that event: an announced start in `[moment − autoStartBefore; moment + autoStartAfter]`, or a stream
 *   that is live in `[moment − autoLiveBefore; moment + autoStartAfter]`.
 * A city outside the catalog in a country of several clocks waits too: which midnight is its own is a guess (`clockGuess`).
 * A webcam channel (`kind: webcam`) is the reserve: a live video whose title fits `titleMatch`, always last in the chain.
 * A video of an unknown channel (or of a small local one, `isTrusted`) is never published here: it waits for a verdict
 * with the likeliest event (`suggestEvent`).
 */
import { PUSH_ONLY_PRIORITY, type StreamsMode } from '@time2fest/contracts';
import type { LiveConfig } from './config';
import { cityOfVideo, isCatalogCity, type Cities, type City } from './cities';
import { countryOfLeader, isBannedLeader, isBannedSpeech, isSpeech } from './speeches';
import { citySlugOf, nearNamed, pattern, placesNamed, plain, type PlaceEvent } from './places';

/** The mode until the owner sets one: everything waits for a yes. */
export const DEFAULT_STREAMS_MODE: StreamsMode = 'review';
/** Reserve sources (webcams) take orders from here, so every other source of the event goes before them. */
export { RESERVE_ORDER } from './config';
export const WEBCAM_KIND = 'webcam';

const NEW_YEAR = pattern([
  'new year', 'new years', 'nye', 'countdown', 'hogmanay', 'fireworks', 'firework', 'ball drop',
  'año nuevo', 'fin de año', 'nochevieja', 'campanadas', 'fuegos artificiales', 'ano novo', 'réveillon', 'virada', 'queima de fogos', 'passagem de ano', 'fim de ano',
  'silvester', 'neujahr', 'feuerwerk', 'nouvel an', 'nouvelle année', 'saint-sylvestre', 'feu dartifice', 'capodanno', 'san silvestro', 'fine anno',
  'sylwester', 'sylwestra', 'nowy rok', 'nowego roku', 'anul nou', 'revelion', 'nova godina', 'novu godinu', 'nove godine', 'novo leto', 'silvestr', 'nový rok',
  'viti i ri', 'nieuwjaar', 'oud en nieuw', 'nyår', 'nytår', 'nyttår', 'uusi vuosi', 'uudenvuoden', 'uusaasta', 'jaunais gads', 'jauno gadu', 'jaunā gada',
  'naujieji metai', 'naujųjų metų', 'szilveszter', 'újév', 'yeni yıl', 'yılbaşı', 'yeni il', 'yangi yil', 'tahun baru', 'năm mới', 'giao thừa',
  'новий рік', 'нового року', 'новим роком', 'новоріч', 'новый год', 'нового года', 'новым годом', 'новогод', 'нова година', 'нову годину', 'нове године', 'жаңа жыл', 'жаңы жыл', 'құтты жыл', 'новогодишн', 'соли нав', 'солинав', 'täze ýyl', 'янги йил',
  'πρωτοχρονι', 'νέο έτος', 'νέου έτους', 'νέα χρονιά', 'ამანორ', 'ახალი წელ', 'ახალ წელ', 'ամանոր', 'նոր տար',
  '新年', '跨年', '元旦', '倒數', '倒数', '煙火', '煙花', '烟花', '年越し', 'カウントダウン', '花火', '새해', '제야', '카운트다운', '타종', '불꽃',
  'ปีใหม่', 'เคานต์ดาวน์', 'नव वर्ष', 'नया साल', 'नए साल', 'رأس السنة', 'السنة الجديدة', 'العام الجديد', 'سال نو', 'نئے سال',
  'bonne année', 'fin dannée', 'compte à rebours', 'feliz año', 'cuenta regresiva', 'conteo regresivo', 'contagem regressiva', 'buon anno', 'conto alla rovescia', 'frohes neues', 'guten rutsch', 'uusivuosi', 'novoletn', 'silvestrovanje',
  'crossover night', 'crossover service', 'cross over night', 'cross over service', 'watch night', 'watchnight', 'mwaka mpya', 'bagong taon', 'áramót', 'gamlárs', 'шинэ жил', 'סילבסטר', 'নতুন বছর', 'අලුත් අවුරුද්ද', 'புத்தாண்டு',
  'नयाँ वर्ष', 'ປີໃໝ່', 'ឆ្នាំថ្មី', 'နှစ်သစ်',
]);
/** A twin, a repeat or a digest: never by itself. */
const NOT_ALONE = pattern([
  'asl', 'sign language', 'audio described', 'audio description', 'replay', 'rerun', 'rebroadcast', 'recap', 'highlights', 'archive', 'reaction', 'simulation', 'roblox', 'fortnite', 'minecraft',
  'around the world', 'repetición', 'reprise', 'wiederholung', 'chinese new year', 'lunar new year', 'повтор', 'архів', 'архив', '重播', '再放送', '다시보기',
]);

/** Every country at once, a clock that runs all day, a game or a drawing: never somebody's celebration, whoever shows it. */
const WHOLE_WORLD = pattern([
  'all countries', 'every country', 'all time zones', 'every time zone', 'time zones', 'timezones', 'worldwide', 'world countdown', 'world clock', 'global countdown', 'across the world', 'across the globe', 'around the globe', 'whole world', 'entire world',
  'todos los paises', 'todo el mundo', 'alrededor del mundo', 'todos os paises', 'pelo mundo', 'ao redor do mundo', 'mundo inteiro', 'autour du monde', 'tour du monde', 'monde entier', 'tous les pays', 'rund um die welt', 'um die welt', 'alle lander', 'in tutto il mondo', 'nel mondo',
  'dunya geneli', 'tum ulkeler', 'dookola swiata', 'все страны', 'всех стран', 'по всему миру', 'вокруг света', 'усі країни', 'всіх країн', 'по всьому світу', 'навколо світу', 'حول العالم', 'دول العالم', '世界各地', '全球', '世界中', '전세계', '전 세계', 'ทั่วโลก',
  '24/7', '24x7', '24 7', '24h live', 'countdown clock', 'countdown timer', 'digital clock', 'live clock', 'timer', 'simulator', 'gameplay', 'animation', 'green screen', 'lofi', 'playlist', 'whatsapp status',
]);

/** The celebration itself in a title: a countdown, fireworks, bells, a show or a party. */
const CELEBRATION = pattern([
  'countdown', 'count down', 'fireworks', 'firework', 'ball drop', 'hogmanay', 'celebration', 'celebrations', 'concert', 'party', 'gala', 'live show', 'light show', 'drone show', 'live from', 'welcomes', 'ring in', 'rings in', 'ringing in',
  'crossover night', 'crossover service', 'cross over night', 'cross over service', 'watch night', 'watchnight',
  'campanadas', 'nochevieja', 'fuegos artificiales', 'cuenta regresiva', 'conteo regresivo', 'cuenta atras', 'fiesta', 'concierto', 'celebracion', 'celebraciones', 'réveillon', 'queima de fogos', 'virada', 'contagem regressiva', 'festa',
  'feuerwerk', 'silvesterparty', 'silvestershow', 'silvesterkonzert', 'konzert', 'feu dartifice', 'feux dartifice', 'compte à rebours', 'fête', 'capodanno in', 'concerto', 'fuochi dartificio', 'conto alla rovescia', 'festa di capodanno',
  'sylwestrowa moc', 'sylwester z', 'sylwester marzeń', 'koncert', 'fajerwerki', 'revelionul', 'artificii', 'ohňostroj', 'tűzijáték', 'vatromet', 'doček', 'ватромет', 'дочек', 'vuurwerk', 'aftellen', 'fyrverkeri', 'fyrverkerier', 'fyrværkeri', 'ilotulitus', 'ilutulestik', 'fejerverkai', 'uguņošana',
  'havai fişek', 'geri sayım', 'konser', 'kembang api', 'hitung mundur', 'pháo hoa', 'đếm ngược', 'giao thừa', 'salyut', 'konsert', 'fişəng',
  'куранти', 'куранты', 'салют', 'феєрверк', 'фейерверк', 'концерт', 'голубой огонек', 'новорічне шоу', 'новогоднее шоу', 'привітання президента', 'звернення президента', 'обращение президента', 'поздравление президента', 'πυροτεχνήματα', 'αντίστροφη μέτρηση', 'συναυλία', 'სალუტი', 'კონცერტი', 'հրավառություն', 'համերգ',
  '跨年晚會', '跨年晚会', '跨年演唱會', '跨年演唱会', '跨年倒數', '倒數', '倒数', '煙火', '煙花', '烟花', '敲鐘', 'カウントダウン', '花火', '除夜の鐘', '제야', '타종', '카운트다운', '불꽃', '해맞이',
  'เคานต์ดาวน์', 'เคาท์ดาวน์', 'พลุ', 'คอนเสิร์ต', 'आतिशबाजी', 'जश्न', 'काउंटडाउन', 'আতশবাজি', 'උත්සවය', 'العد التنازلي', 'ألعاب نارية', 'الألعاب النارية', 'احتفالات', 'حفل', 'آتش بازی', 'جشن', 'זיקוקים', 'ספירה לאחור',
]);
/** News around the night: with such a word even «fireworks» may be a report about them. */
const NEWS_TALK = pattern([
  'preparation', 'preparations', 'prepares', 'preparing', 'ahead of', 'price', 'prices', 'weather', 'forecast', 'traffic', 'breaking', 'top news', 'news update', 'headlines', 'security', 'arrested', 'ban', 'banned', 'explained', 'press conference', 'interview', 'horoscope',
  'preparativos', 'precio', 'precios', 'clima', 'noticias', 'noticiero', 'preparativi', 'meteo', 'météo', 'préparatifs', 'vorbereitungen', 'wetter', 'nachrichten', 'hazırlık', 'hava durumu', 'haberler', 'persiapan', 'harga', 'cuaca', 'tin tức', 'thời sự',
  'подготовка', 'підготовка', 'новости', 'новини', 'погода', 'से पहले', 'तैयारी', '天氣', '低溫', 'ニュース', '뉴스', '날씨', 'ข่าว', 'أخبار', 'استعدادات',
]);
/** «New Year 2027 LIVE» and little more: the show itself, a report has more to say. */
const SHORT_TITLE = { words: 6, letters: 45 };
/** A TV channel shows news all night long: unless its title names the celebration, somebody looks at the video first. */
export function needsLook(title: string | null | undefined, channel: Pick<AutoChannel, 'kind'>): boolean {
  if (channel.kind !== 'tv') return false;
  const t = plain(title ?? '').trim();
  if (NEWS_TALK.test(t)) return true;
  return !CELEBRATION.test(t) && !isSpeech(title) && (t.length > SHORT_TITLE.letters || t.split(/\s+/).length > SHORT_TITLE.words);
}

/** The seasons a title may name: a title with only other years is an old one. */
export function isNewYearTitle(title: string | null | undefined, seasonYears: readonly number[]): boolean {
  if (!title) return false;
  // Without its marks «Việt Nam mới» (new in Vietnam) reads like «năm mới» (new year).
  const t = plain(title).replaceAll('viet nam moi', 'viet nam');
  if (!NEW_YEAR.test(t) || NOT_ALONE.test(t) || WHOLE_WORLD.test(t) || isBannedLeader(title)) return false;
  const years = [...t.matchAll(/(?<!\d)20\d\d(?!\d)/g)].map((m) => Number(m[0]));
  return years.length === 0 || years.some((y) => seasonYears.includes(y));
}

/** Announced for a time more than a day ago and never started: a page left from another year, not this New Year. */
export const isAbandoned = (v: Pick<AutoVideo, 'liveBroadcastContent' | 'scheduledStartTime'>, now: number): boolean =>
  v.liveBroadcastContent === 'upcoming' && v.scheduledStartTime !== null && v.scheduledStartTime < now - 86_400_000;

export interface AutoVideo {
  title?: string | null;
  liveBroadcastContent: string | null;
  scheduledStartTime: number | null;
  embeddable: boolean | null;
  privacyStatus: string | null;
  /** The channel's name: names the place of a video that waits when its title does not. */
  channelTitle?: string | null;
}

export interface AutoChannel {
  kind: string;
  state: string;
  blacklisted: boolean;
  eventIds?: readonly string[];
  titleMatch?: string | null;
  priority?: number;
}

/**
 * A channel whose videos may be published without a verdict: on our list, not on the blacklist. The small local people of
 * the push-only list (kind `irl`) are followed like the others, but their videos wait like an unknown channel's.
 */
export function isTrusted(channel: AutoChannel): boolean {
  return channel.state === 'watched' && !channel.blacklisted && !(channel.kind === 'irl' && (channel.priority ?? 1) >= PUSH_ONLY_PRIORITY);
}

const playable = (v: AutoVideo): boolean =>
  v.privacyStatus === 'public' && v.embeddable === true && (v.liveBroadcastContent === 'live' || v.liveBroadcastContent === 'upcoming');

/** Does the video's time fit the event moment? */
export function timeFits(v: Pick<AutoVideo, 'liveBroadcastContent' | 'scheduledStartTime'>, moment: number, now: number, cfg: LiveConfig): boolean {
  const last = moment + cfg.autoStartAfterMs;
  if (v.liveBroadcastContent === 'live') return now >= moment - cfg.autoLiveBeforeMs && now <= last;
  const at = v.scheduledStartTime;
  return at !== null && at >= moment - cfg.autoStartBeforeMs && at <= last && now <= last;
}

/** The years a title of this season may name: the year of the moment (UTC) and its neighbours across midnight. */
const yearsOf = (events: readonly Pick<PlaceEvent, 'moment'>[]): number[] => {
  const out = new Set<number>();
  for (const e of events) {
    out.add(new Date(e.moment - 86_400_000).getUTCFullYear());
    out.add(new Date(e.moment + 86_400_000).getUTCFullYear());
  }
  return [...out];
};

/** `titleMatch` of a webcam: variants separated by `|`, any of them inside the title; none set = every title fits. */
export function webcamTitleFits(title: string | null | undefined, titleMatch: string | null | undefined): boolean {
  if (!titleMatch) return true;
  if (!title) return false;
  const t = plain(title);
  return titleMatch.split('|').some((m) => m.trim() !== '' && t.includes(plain(m.trim())));
}

/** Countries whose other clocks are islands the catalog names: any other city has the clock of this one. */
const MAINLAND: Readonly<Record<string, string>> = { ES: 'madrid', PT: 'lisbon', CL: 'santiago', EC: 'guayaquil', NZ: 'auckland' };

/**
 * The events a New Year video may be for: the place its title names, else the channel's own place, where the time fits.
 * `sure` = the place needs no second look: a city of ours, the channel's own place, or a country the channel belongs to
 * (a channel of many places: any country). A foreign country in a local channel's title and a city we do not hold are not.
 */
function fitting<E extends PlaceEvent>(video: AutoVideo, channel: AutoChannel | null, shown: readonly E[], now: number, cfg: LiveConfig, cities?: Cities): { fit: E[]; sure: boolean } {
  if (!video.title || !isNewYearTitle(video.title, yearsOf(shown))) return { fit: [], sure: false };
  const own = shown.filter((e) => channel?.eventIds?.includes(e.eventId));
  let named = placesNamed(video.title, shown);
  if (named.digest) return { fit: [], sure: false };
  // «Réveillon Marrakech»: a big city with a name of its own says its country.
  const alone = named.by === 'none' ? (countryOfLeader(video.title) ?? cities?.countryOf(video.title)) : null;
  if (alone) named = { events: shown.filter((e) => e.country === alone), by: 'country', digest: false };
  let list = named.events;
  let sure = true;
  if (named.by === 'none' && own.length === 0 && video.channelTitle) {
    named = placesNamed(video.channelTitle, shown);
    return { fit: named.events.filter((e) => timeFits(video, e.moment, now, cfg)), sure: false };
  }
  if (named.by === 'none') list = own;
  else if (named.by !== 'city') {
    const home = list.filter((e) => own.some((o) => o.eventId === e.eventId));
    sure = own.length ? home.length > 0 : named.by === 'country';
    if (home.length) list = home;
  }
  // A city outside the catalog keeps the clock of the mainland, not of the islands.
  const iso = list[0]?.country;
  const mainland = iso && list.every((e) => e.country === iso) ? MAINLAND[iso] : undefined;
  if (iso && mainland && list.length > 1) {
    const city = cities?.named(video.title, iso);
    if (city && !isCatalogCity(city, shown.filter((e) => e.country === iso))) list = list.filter((e) => citySlugOf(e.eventId) === mainland);
  }
  const title = video.title;
  return { fit: list.filter((e) => timeFits(video, e.moment, now, cfg) && !isBannedSpeech(title, e.country)), sure };
}

/**
 * Is the event of a video a guess of its city's clock? The catalog's midnights of the country differ, and `city` is outside
 * the catalog. Not a guess: a country whose other clocks are islands, a big city with a known clock, the channel's own place.
 */
export function clockGuess(city: City | null, eventId: string, events: readonly PlaceEvent[], ownEvents: readonly string[] = []): boolean {
  const event = events.find((e) => e.eventId === eventId);
  if (!city || !event?.country || MAINLAND[event.country]) return false;
  const clocks = (list: readonly PlaceEvent[]) => new Set(list.map((e) => e.moment)).size;
  if (clocks(events.filter((e) => !e.hidden && e.country === event.country)) < 2) return false;
  if (ownEvents.includes(eventId) && clocks(events.filter((e) => ownEvents.includes(e.eventId))) === 1) return false;
  return !nearNamed(Object.values(city.name).join(' | '), event);
}

/** The event a video of a watched channel is published for by itself, or `null` = it waits for the owner. */
export function autoEvent(video: AutoVideo, channel: AutoChannel, events: readonly PlaceEvent[], now: number, cfg: LiveConfig, cities?: Cities): string | null {
  if (!isTrusted(channel) || !playable(video)) return null;
  const shown = events.filter((e) => !e.hidden);
  const own = shown.filter((e) => channel.eventIds?.includes(e.eventId));
  if (channel.kind === WEBCAM_KIND) {
    const [event] = own;
    if (!event || own.length !== 1 || video.liveBroadcastContent !== 'live' || !webcamTitleFits(video.title, channel.titleMatch)) return null;
    return now <= event.moment + cfg.windowAfterMs ? event.eventId : null;
  }
  if (needsLook(video.title, channel)) return null;
  const { fit, sure } = fitting(video, channel, shown, now, cfg, cities);
  const [event] = fit;
  if (!sure || fit.length !== 1 || !event) return null;
  return clockGuess(cityOfVideo(cities, [video.title, video.channelTitle], event, shown), event.eventId, shown, channel.eventIds) ? null : event.eventId;
}

/**
 * The likeliest event of a video that waits for a yes, or `null` when its place or time is not clear. Several events of
 * one country: the nearest midnight, its main celebration, then the channel's own order.
 */
export function suggestEvent(video: AutoVideo, channel: AutoChannel | null, events: readonly PlaceEvent[], now: number, cfg: LiveConfig, cities?: Cities): string | null {
  if (!playable(video) || channel?.blacklisted || channel?.kind === WEBCAM_KIND) return null;
  const { fit } = fitting(video, channel, events.filter((e) => !e.hidden), now, cfg, cities);
  if (new Set(fit.map((e) => e.country ?? e.eventId)).size !== 1) return null;
  const at = video.liveBroadcastContent === 'live' ? now : (video.scheduledStartTime ?? now);
  const rank = (e: PlaceEvent) => channel?.eventIds?.indexOf(e.eventId) ?? 0;
  const [best] = [...fit].sort((a, b) => Math.abs(a.moment - at) - Math.abs(b.moment - at) || Number(b.main ?? false) - Number(a.main ?? false) || rank(a) - rank(b));
  return best?.eventId ?? null;
}

/** Official sites of celebrations and cities (subdomains included): what a proposal's evidence page is compared with. */
export const OFFICIAL_SITES: readonly string[] = [
  'tsq.org', 'timessquarenyc.org', 'sydneynewyearseve.com', 'cityofsydney.nsw.gov.au', 'discoverhongkong.com', 'ura.gov.sg', 'marinabaysingaporecountdown.com', 'edinburghshogmanay.com',
  'london.gov.uk', 'aucklandnz.com', 'seoul.go.kr', 'gov.taipei', 'metro.tokyo.lg.jp', 'berlin.de', 'wien.gv.at', 'roma.it', 'madrid.es', 'lisboa.pt', 'prefeitura.rio', 'rio.rj.gov.br',
  'cdmx.gob.mx', 'buenosaires.gob.ar', 'chicago.gov', 'toronto.ca', 'calgary.ca', 'visitdubai.com', 'emaar.com', 'visitreykjavik.is', 'cityofathens.gr', 'visitmadeira.com',
];

export function isOfficialEvidence(url: string | null): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && OFFICIAL_SITES.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

/** Only rows last decided by the server or the agent are the autopilot's: what the owner touched stays the owner's. */
export const autopilotMayTouch = (stateChangedBy: string | null): boolean => stateChangedBy !== null && /^(system|agent):/.test(stateChangedBy);

/** A candidate worth a fresh look now: a New Year title (or a webcam) with an event of its places close to midnight. */
export function worthRecheck(video: { title?: string | null; ytFetchedAt: number | null }, channelMoments: readonly number[], now: number, cfg: LiveConfig, seasonYears: readonly number[]): boolean {
  if (video.ytFetchedAt !== null && now - video.ytFetchedAt < cfg.recheckEveryMs) return false;
  if (!isNewYearTitle(video.title, seasonYears)) return false;
  return channelMoments.some((m) => now >= m - cfg.autoLiveBeforeMs && now <= m + cfg.autoStartAfterMs);
}
export { yearsOf as seasonYearsOf };

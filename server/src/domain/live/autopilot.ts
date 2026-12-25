/**
 * The autopilot of the stream sources (SPEC-21b), ring 1 — pure: which found video may be published without the owner,
 * and for which event. Time and configuration are parameters.
 *
 * A video of a watched channel is published by itself only when ALL of this holds:
 * - it is public, embeddable and `upcoming` or `live` now;
 * - its title says it is about the New Year (`isNewYearTitle`) and is not a repeat, a sign-language twin or a digest;
 * - its place is certain: exactly one event of the places named in the title fits the time, or no place is named and
 *   the channel belongs to one place (`eventIds`);
 * - the time fits that event: an announced start in `[moment − autoStartBefore; moment + autoStartAfter]`, or a stream
 *   that is live in `[moment − autoLiveBefore; moment + autoStartAfter]`.
 * A webcam channel (`kind: webcam`) is the reserve: a live video whose title fits `titleMatch`, always last in the chain.
 * A video of an unknown channel needs an evidence page on an official site (`OFFICIAL_SITES`). Everything else waits.
 */
import type { StreamsMode } from '@time2fest/contracts';
import type { LiveConfig } from './config';
import type { LiveEvent } from './moment';

/** The mode until the owner sets one: everything waits for a yes. */
export const DEFAULT_STREAMS_MODE: StreamsMode = 'review';
/** Reserve sources (webcams) take orders from here, so every other source of the event goes before them. */
export { RESERVE_ORDER } from './config';
export const WEBCAM_KIND = 'webcam';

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
const pattern = (words: readonly string[]): RegExp => {
  const parts = words.map((w) => {
    const p = plain(w);
    return LATIN.test(p) ? `(?<![\\p{L}\\p{N}])${escape(p)}(?![\\p{L}\\p{N}])` : escape(p);
  });
  return new RegExp(parts.join('|'), 'u');
};

const NEW_YEAR = pattern([
  'new year', 'new years', 'nye', 'countdown', 'hogmanay', 'fireworks', 'firework', 'ball drop',
  'año nuevo', 'fin de año', 'nochevieja', 'campanadas', 'fuegos artificiales', 'ano novo', 'réveillon', 'virada', 'queima de fogos', 'passagem de ano', 'fim de ano',
  'silvester', 'neujahr', 'feuerwerk', 'nouvel an', 'nouvelle année', 'saint-sylvestre', 'feu dartifice', 'capodanno', 'san silvestro', 'fine anno',
  'sylwester', 'sylwestra', 'nowy rok', 'nowego roku', 'anul nou', 'revelion', 'nova godina', 'novu godinu', 'nove godine', 'novo leto', 'silvestr', 'nový rok',
  'viti i ri', 'nieuwjaar', 'oud en nieuw', 'nyår', 'nytår', 'nyttår', 'uusi vuosi', 'uudenvuoden', 'uusaasta', 'jaunais gads', 'jauno gadu', 'jaunā gada',
  'naujieji metai', 'naujųjų metų', 'szilveszter', 'újév', 'yeni yıl', 'yılbaşı', 'yeni il', 'yangi yil', 'tahun baru', 'năm mới', 'giao thừa',
  'новий рік', 'нового року', 'новим роком', 'новоріч', 'новый год', 'нового года', 'новым годом', 'новогод', 'нова година', 'нову годину', 'нове године', 'жаңа жыл', 'янги йил',
  'πρωτοχρονι', 'νέο έτος', 'νέου έτους', 'νέα χρονιά', 'ამანორ', 'ახალი წელ', 'ახალ წელ', 'ամանոր', 'նոր տար',
  '新年', '跨年', '元旦', '倒數', '倒数', '煙火', '煙花', '烟花', '年越し', 'カウントダウン', '花火', '새해', '제야', '카운트다운', '타종', '불꽃',
  'ปีใหม่', 'เคานต์ดาวน์', 'नव वर्ष', 'नया साल', 'नए साल', 'رأس السنة', 'السنة الجديدة', 'العام الجديد', 'سال نو', 'نئے سال',
]);
/** A twin, a repeat or a digest: never by itself. */
const NOT_ALONE = pattern([
  'asl', 'sign language', 'audio described', 'audio description', 'replay', 'rerun', 'rebroadcast', 'recap', 'highlights', 'archive', 'reaction', 'simulation', 'roblox', 'fortnite', 'minecraft',
  'around the world', 'repetición', 'reprise', 'wiederholung', 'chinese new year', 'lunar new year', 'повтор', 'архів', 'архив', '重播', '再放送', '다시보기',
]);

/** The seasons a title may name: a title with only other years is an old one. */
export function isNewYearTitle(title: string | null | undefined, seasonYears: readonly number[]): boolean {
  if (!title) return false;
  const t = plain(title);
  if (!NEW_YEAR.test(t) || NOT_ALONE.test(t)) return false;
  const years = [...t.matchAll(/(?<!\d)20\d\d(?!\d)/g)].map((m) => Number(m[0]));
  return years.length === 0 || years.some((y) => seasonYears.includes(y));
}

/** City slugs that are ordinary words in a title. */
const AMBIGUOUS = new Set(['christmas', 'easter', 'midway', 'south-georgia', 'victoria-sc', 'george-town', 'georgetown']);
/** Other names of a city people put into a title (the slug itself is always one). */
const ALIASES: Readonly<Record<string, readonly string[]>> = {
  'new-york': ['times square', 'nyc', 'nueva york', 'nova york'],
  'rio-de-janeiro': ['copacabana', 'rio'],
  london: ['big ben', 'london eye', 'londres', 'лондон'],
  paris: ['champs-elysees', 'arc de triomphe', 'eiffel', 'париж'],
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
  istanbul: ['i̇stanbul', 'taksim'],
  moscow: ['москв', 'red square'],
  kyiv: ['kiev', 'київ', 'києв'],
  'mexico-city': ['cdmx', 'ciudad de mexico'],
  'new-delhi': ['delhi'],
  'las-vegas': ['vegas'],
  'los-angeles': ['grand park'],
  honolulu: ['waikiki', 'hawaii'],
  'kuala-lumpur': ['petronas', 'klcc'],
  'ho-chi-minh': ['saigon', 'sai gon', 'hcm', 'tp hcm', 'tphcm'],
  copenhagen: ['kobenhavn'],
  reykjavik: ['iceland'],
};

/** `evt_las-vegas_2027` → `las-vegas`. */
export const citySlugOf = (eventId: string): string => eventId.replace(/^evt_/, '').replace(/_[^_]*$/, '');

const placeCache = new Map<string, RegExp | null>();
function placePattern(slug: string): RegExp | null {
  let p = placeCache.get(slug);
  if (p === undefined) {
    const own = AMBIGUOUS.has(slug) ? [] : [slug.replace(/-/g, ' ')];
    const words = [...own, ...(ALIASES[slug] ?? [])];
    p = words.length ? pattern(words) : null;
    placeCache.set(slug, p);
  }
  return p;
}

type EventLike = Pick<LiveEvent, 'eventId' | 'zoneId' | 'moment' | 'hidden'>;

/** The events whose city the title names. */
export function eventsNamed<E extends EventLike>(title: string, events: readonly E[]): E[] {
  const t = plain(title);
  return events.filter((e) => placePattern(citySlugOf(e.eventId))?.test(t));
}

export interface AutoVideo {
  title?: string | null;
  liveBroadcastContent: string | null;
  scheduledStartTime: number | null;
  embeddable: boolean | null;
  privacyStatus: string | null;
}

export interface AutoChannel {
  kind: string;
  state: string;
  blacklisted: boolean;
  eventIds?: readonly string[];
  titleMatch?: string | null;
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
const yearsOf = (events: readonly EventLike[]): number[] => {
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

/** The event a video of a watched channel is published for by itself, or `null` = it waits for the owner. */
export function autoEvent(video: AutoVideo, channel: AutoChannel, events: readonly EventLike[], now: number, cfg: LiveConfig): string | null {
  if (channel.state !== 'watched' || channel.blacklisted || !playable(video)) return null;
  const shown = events.filter((e) => !e.hidden);
  const own = shown.filter((e) => channel.eventIds?.includes(e.eventId));
  if (channel.kind === WEBCAM_KIND) {
    const [event] = own;
    if (!event || own.length !== 1 || video.liveBroadcastContent !== 'live' || !webcamTitleFits(video.title, channel.titleMatch)) return null;
    return now <= event.moment + cfg.windowAfterMs ? event.eventId : null;
  }
  if (!video.title || !isNewYearTitle(video.title, yearsOf(shown))) return null;
  const named = eventsNamed(video.title, shown);
  const fit = (named.length ? named : own).filter((e) => timeFits(video, e.moment, now, cfg));
  return fit.length === 1 && fit[0] ? fit[0].eventId : null;
}

/** Official sites of celebrations and cities: evidence there lets an unknown channel in (subdomains included). */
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

/** An agent's proposal from an unknown channel: the event the agent named, with official evidence and every other rule. */
export function autoProposal(video: AutoVideo & { eventId: string | null; evidenceUrl: string | null }, events: readonly EventLike[], now: number, cfg: LiveConfig): string | null {
  if (!video.eventId || !video.title || !playable(video) || !isOfficialEvidence(video.evidenceUrl)) return null;
  const shown = events.filter((e) => !e.hidden);
  const event = shown.find((e) => e.eventId === video.eventId);
  if (!event || !isNewYearTitle(video.title, yearsOf(shown)) || !timeFits(video, event.moment, now, cfg)) return null;
  const named = eventsNamed(video.title, shown);
  return named.length === 0 || named.some((e) => e.eventId === event.eventId) ? event.eventId : null;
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

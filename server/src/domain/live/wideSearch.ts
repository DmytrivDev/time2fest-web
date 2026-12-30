/**
 * The plan of the world-wide YouTube searches of the night (SPEC-21b), ring 1 — pure. `search.list` gives few calls per
 * quota day, and one phrase in ONE language works best (checked on the real API, 2026-12-25), so every midnight gets a few
 * slots from −30 to −3 min (owner, 2026-12-26: later searches find the late streams; the scene gives way at −30) and each slot asks one phrase in one language.
 *
 * - `wideSlots`: the slots of the season, from the events alone — the same after a restart. Every midnight gets at least
 *   one, places and languages decide who gets more; one quota day never holds more than `wideSearchesPerDay`.
 * - `NAMED_SEARCHES`: the addresses of heads of state and well-known shows by name, taken from the same daily limit.
 * - `wideQuery`: what a slot asks, from the places of its midnight still WITHOUT a source: languages take turns by the
 *   number of such places (D'Hondt); the same language again names one of the places, by turns its country and its city (the
 *   city alone in the big countries). Nothing left without a source = no search.
 */
import type { LiveConfig } from './config';
import type { LiveEvent } from './moment';
import { citySlugOf, cityToSearch } from './places';
import { quotaDay } from './quota';
import { NAMED_SEARCHES, type NamedSearch } from './speeches';

const MIN = 60_000;

/** The search phrase of a language; `{y}` is the coming year. */
const PHRASES: Readonly<Record<string, string>> = {
  en: 'new year {y} live',
  fr: 'nouvel an {y} en direct',
  es: 'año nuevo {y} en vivo',
  pt: 'réveillon {y} ao vivo',
  de: 'silvester {y} live',
  it: 'capodanno {y} diretta',
  nl: 'oud en nieuw {y} live',
  ar: 'رأس السنة {y} مباشر',
  ru: 'новый год {y} прямой эфир',
  uk: 'новий рік {y} наживо',
  pl: 'sylwester {y} na żywo',
  cs: 'silvestr {y} živě',
  sk: 'silvester {y} naživo',
  hu: 'szilveszter {y} élő',
  ro: 'revelion {y} live',
  bg: 'нова година {y} на живо',
  sr: 'nova godina {y} uživo',
  sl: 'silvestrovanje novo leto {y} v živo',
  mk: 'нова година {y} во живо',
  sq: 'viti i ri {y} live',
  el: 'πρωτοχρονιά {y} ζωντανά',
  tr: 'yılbaşı {y} canlı',
  sv: 'nyår {y} live',
  da: 'nytår {y} live',
  no: 'nyttår {y} live',
  fi: 'uusi vuosi {y} live',
  et: 'uusaasta {y} otse',
  lv: 'jaunais gads {y} tiešraide',
  lt: 'naujieji metai {y} tiesiogiai',
  ka: 'ახალი წელი {y} live',
  hy: 'ամանոր {y} ուղիղ',
  az: 'yeni il {y} canlı',
  uz: 'yangi yil {y} jonli',
  fa: 'سال نو {y} زنده',
  he: 'סילבסטר {y} שידור חי',
  hi: 'नया साल {y} live',
  bn: 'নতুন বছর {y} live',
  si: 'අලුත් අවුරුද්ද {y} live',
  ne: 'नयाँ वर्ष {y} live',
  th: 'ปีใหม่ {y} ถ่ายทอดสด',
  lo: 'ປີໃໝ່ {y} live',
  km: 'ឆ្នាំថ្មី {y} live',
  my: 'နှစ်သစ် {y} live',
  vi: 'chào năm mới {y} trực tiếp',
  id: 'tahun baru {y} live',
  tl: 'bagong taon {y} live',
  zh: '跨年 {y} 直播',
  ja: '年越し {y} ライブ',
  ko: '새해 카운트다운 {y}',
  mn: 'шинэ жил {y} live',
  sw: 'mwaka mpya {y} live',
};

/** The languages people title their streams in, the main one first; a country not listed uses English. */
const SPOKEN: Readonly<Record<string, string>> = {
  AD: 'es fr', AE: 'ar en', AL: 'sq', AM: 'hy ru', AO: 'pt', AR: 'es', AT: 'de', AW: 'nl es', AX: 'sv', AZ: 'az ru', BA: 'sr', BD: 'bn', BE: 'nl fr', BF: 'fr', BG: 'bg', BH: 'ar', BI: 'fr', BJ: 'fr', BL: 'fr', BN: 'id',
  BO: 'es', BQ: 'nl', BR: 'pt', BY: 'ru', CD: 'fr', CF: 'fr', CG: 'fr', CH: 'de fr', CI: 'fr', CL: 'es', CM: 'fr en', CN: 'zh', CO: 'es', CR: 'es', CU: 'es', CV: 'pt', CW: 'nl', CY: 'el', CZ: 'cs', DE: 'de', DJ: 'fr', DK: 'da', DO: 'es',
  DZ: 'fr ar', EC: 'es', EE: 'et ru', EG: 'ar', EH: 'ar', ES: 'es', FI: 'fi', FO: 'da', FR: 'fr', GA: 'fr', GE: 'ka ru', GF: 'fr', GL: 'da', GN: 'fr', GP: 'fr', GQ: 'es fr', GR: 'el', GT: 'es', GW: 'pt', HK: 'zh en', HN: 'es', HR: 'sr',
  HT: 'fr', HU: 'hu', ID: 'id', IL: 'he', IN: 'hi en', IQ: 'ar', IR: 'fa', IT: 'it', JO: 'ar', JP: 'ja', KE: 'en sw', KG: 'ru', KH: 'km', KM: 'fr', KP: 'ko', KR: 'ko', KW: 'ar', KZ: 'ru', LA: 'lo', LB: 'ar fr', LI: 'de', LK: 'si en',
  LT: 'lt', LU: 'fr de', LV: 'lv ru', LY: 'ar', MA: 'fr ar', MC: 'fr', MD: 'ro ru', ME: 'sr', MF: 'fr', MG: 'fr', MK: 'mk', ML: 'fr', MM: 'my', MN: 'mn', MO: 'zh', MQ: 'fr', MR: 'fr ar', MX: 'es', MY: 'id en', MZ: 'pt', NC: 'fr', NE: 'fr',
  NI: 'es', NL: 'nl', NO: 'no', NP: 'ne', OM: 'ar', PA: 'es', PE: 'es', PF: 'fr', PH: 'en tl', PL: 'pl', PM: 'fr', PR: 'es', PS: 'ar', PT: 'pt', PY: 'es', QA: 'ar', RE: 'fr', RO: 'ro', RS: 'sr', RU: 'ru', SA: 'ar', SD: 'ar', SE: 'sv',
  SG: 'en zh', SI: 'sl', SJ: 'no', SK: 'sk', SM: 'it', SN: 'fr', SO: 'ar', SR: 'nl', ST: 'pt', SV: 'es', SY: 'ar', TD: 'fr', TF: 'fr', TG: 'fr', TH: 'th', TJ: 'ru', TL: 'pt', TM: 'ru', TN: 'fr ar', TR: 'tr', TW: 'zh', TZ: 'sw en', UA: 'uk',
  UY: 'es', UZ: 'uz ru', VA: 'it', VE: 'es', VN: 'vi', VU: 'en fr', WF: 'fr', XK: 'sq', YE: 'ar', YT: 'fr',
};
const languagesOf = (iso: string | undefined): string[] => (iso ? (SPOKEN[iso] ?? 'en') : 'en').split(' ');

/** The regions YouTube has a version for: any other `regionCode` may be refused. */
const REGIONS = new Set(
  'AE AR AT AU AZ BA BD BE BG BH BO BR BY CA CH CL CO CR CY CZ DE DK DO DZ EC EE EG ES FI FR GB GE GH GR GT HK HN HR HU ID IE IL IN IQ IS IT JM JO JP KE KH KR KW KZ LA LB LI LK LT LU LV LY MA MD ME MK MT MX MY NG NI NL NO NP NZ OM PA PE PG PH PK PL PR PT PY QA RO RS RU SA SE SG SI SK SN SV TH TN TR TW TZ UA UG US UY VE VN YE ZA ZW'.split(' '),
);

export type WideConfig = Pick<LiveConfig, 'wideSearchesPerDay' | 'wideMaxPerMidnight' | 'wideBeforeMs' | 'wideUntilMs' | 'dayTimeZone'>;
type WideEvent = Pick<LiveEvent, 'eventId' | 'moment' | 'hidden' | 'country' | 'main'>;

export interface WideSlot {
  /** Stable over restarts: the midnight and the number of the slot. */
  key: string;
  /** Epoch ms of the midnight the slot belongs to. */
  moment: number;
  /** When it is due, epoch ms. */
  at: number;
  index: number;
  /** Asks this by name, whether the place has a source or not. */
  named?: NamedSearch;
}

export interface WideQuery {
  q: string;
  relevanceLanguage: string;
  regionCode?: string;
}

/** Few searches have fixed times: when people are already gathering, with time left for the owner to answer. */
const LONE_BEFORE_MS = 20 * MIN;
const PAIR_BEFORE_MS = [25 * MIN, 10 * MIN] as const;
/** Slot times: one alone and a pair as above, else spread evenly over the window. */
function timeOf(moment: number, index: number, count: number, cfg: WideConfig): number {
  const inside = (before: number) => moment - Math.max(cfg.wideUntilMs, Math.min(before, cfg.wideBeforeMs));
  if (count === 1) return inside(LONE_BEFORE_MS);
  if (count === PAIR_BEFORE_MS.length) return inside(PAIR_BEFORE_MS[index] as number);
  return moment - cfg.wideBeforeMs + Math.round(((cfg.wideBeforeMs - cfg.wideUntilMs) * index) / (count - 1));
}

/** Searches per midnight of one quota day: one each, then the biggest weight per search already given. */
function share(weights: readonly { weight: number; max: number }[], budget: number): number[] {
  const out = weights.map(() => 0);
  let left = budget;
  for (let i = 0; i < out.length && left > 0; i++, left--) out[i] = 1;
  while (left > 0) {
    let best = -1;
    weights.forEach((w, i) => {
      const have = out[i] as number;
      if (have === 0 || have >= w.max) return;
      if (best < 0 || w.weight / have > (weights[best] as { weight: number }).weight / (out[best] as number)) best = i;
    });
    if (best < 0) break;
    out[best] = (out[best] as number) + 1;
    left -= 1;
  }
  return out;
}

/** Nobody searches for Russia and Belarus (owner, 2026-12-30): there only the channels he left on the list. */
const NOT_SEARCHED = new Set(['RU', 'BY']);
export const isSearched = (e: { country?: string | null }): boolean => !NOT_SEARCHED.has(e.country ?? '');

/** Every search slot of the events' midnights, by time. */
export function wideSlots(events: readonly WideEvent[], cfg: WideConfig): WideSlot[] {
  const byMoment = new Map<number, WideEvent[]>();
  for (const e of events) if (!e.hidden && isSearched(e)) byMoment.set(e.moment, [...(byMoment.get(e.moment) ?? []), e]);
  const days = new Map<string, number[]>();
  for (const moment of [...byMoment.keys()].sort((a, b) => a - b)) {
    const day = quotaDay(moment - 1, cfg.dayTimeZone);
    days.set(day, [...(days.get(day) ?? []), moment]);
  }
  const slots: WideSlot[] = [];
  for (const moments of days.values()) {
    const named = moments
      .flatMap((moment) => NAMED_SEARCHES.filter((n) => (byMoment.get(moment) ?? []).some((e) => e.country === n.country)).map((n) => ({ moment, n })))
      .slice(0, Math.max(0, cfg.wideSearchesPerDay - moments.length));
    for (const { moment, n } of named) slots.push({ key: `${new Date(moment).toISOString().slice(0, 16)}#${n.country}-${n.beforeMin}`, moment, at: moment - n.beforeMin * MIN, index: 0, named: n });
    const weights = moments.map((m) => {
      const own = byMoment.get(m) ?? [];
      const languages = new Set(own.flatMap((e) => languagesOf(e.country))).size;
      return { weight: Math.sqrt(own.length * languages), max: Math.min(cfg.wideMaxPerMidnight, 1 + 2 * own.length) };
    });
    share(weights, cfg.wideSearchesPerDay - named.length).forEach((count, i) => {
      const moment = moments[i] as number;
      for (let index = 0; index < count; index++) slots.push({ key: `${new Date(moment).toISOString().slice(0, 16)}#${index}`, moment, at: timeOf(moment, index, count, cfg), index });
    });
  }
  return slots.sort((a, b) => a.at - b.at || a.moment - b.moment || a.index - b.index || (a.key < b.key ? -1 : 1));
}

/** The slots due now: their time has come and their midnight has not. */
export function dueSlots(slots: readonly WideSlot[], now: number): WideSlot[] {
  return slots.filter((s) => s.at <= now && now < s.moment);
}

/** Nobody lives there and names no stream after it; and the names people do write. */
const UNINHABITED = new Set(['UM', 'TF', 'GS', 'AQ', 'BV', 'HM']);
const SHORT: Readonly<Record<string, string>> = { HK: 'Hong Kong', MO: 'Macau', GB: 'UK' };
const nameIn = (iso: string, lang: string): string | undefined => (lang === 'en' && SHORT[iso]) || new Intl.DisplayNames([lang, 'en'], { type: 'region', fallback: 'none' }).of(iso);
/** People there name the city, not the country. */
const BY_CITY = new Set(['US', 'AU', 'CA', 'BR', 'MX', 'RU']);
/** Cities in the letters of their language; a city missing here is named in Latin letters. */
const LOCAL_CITY: Readonly<Record<string, string>> = {
  beijing: '北京', 'hong-kong': '香港', taipei: '台北', macau: '澳門', tokyo: '東京', seoul: '서울', bangkok: 'กรุงเทพ', dubai: 'دبي', cairo: 'القاهرة', beirut: 'بيروت', riyadh: 'الرياض', baghdad: 'بغداد', doha: 'الدوحة',
  kuwait: 'الكويت', manama: 'المنامة', muscat: 'مسقط', amman: 'عمان', damascus: 'دمشق', tehran: 'تهران', athens: 'Αθήνα', nicosia: 'Λευκωσία', sofia: 'София', skopje: 'Скопје', kyiv: 'Київ', tbilisi: 'თბილისი', yerevan: 'Երևան',
  minsk: 'Минск', almaty: 'Алматы', bishkek: 'Бишкек', dushanbe: 'Душанбе', ashgabat: 'Ашхабад', moscow: 'Москва', kaliningrad: 'Калининград', samara: 'Самара', yekaterinburg: 'Екатеринбург', omsk: 'Омск', novosibirsk: 'Новосибирск',
  irkutsk: 'Иркутск', yakutsk: 'Якутск', vladivostok: 'Владивосток', magadan: 'Магадан', kamchatka: 'Петропавловск-Камчатский', ulaanbaatar: 'Улаанбаатар', 'new-delhi': 'दिल्ली', dhaka: 'ঢাকা', kathmandu: 'काठमाडौं',
};
const LETTERS = new Set(['ar', 'fa', 'zh', 'ja', 'ko', 'th', 'el', 'bg', 'mk', 'uk', 'ka', 'hy', 'ru', 'mn', 'hi', 'bn', 'ne']);
/** The cities of this language's own countries are in its letters: «Ереван» of a Russian search stays Latin. */
const ownLetters = (lang: string, iso: string | undefined): boolean => LETTERS.has(lang) && (lang === 'ru' ? iso !== undefined && ['RU', 'BY', 'KZ', 'KG', 'TJ', 'TM'].includes(iso) : languagesOf(iso)[0] === lang || lang === 'ar');

function cityIn(e: WideEvent, lang: string): string | null {
  const local = ownLetters(lang, e.country) ? LOCAL_CITY[citySlugOf(e.eventId)] : undefined;
  return local ?? cityToSearch(e.eventId);
}

/** The first event of every country, then the second ones: the turns of the names. */
function byTurns(list: readonly WideEvent[]): { event: WideEvent; first: boolean }[] {
  const seen = new Map<string, number>();
  return list
    .map((event) => {
      const nth = seen.get(event.country ?? '') ?? 0;
      seen.set(event.country ?? '', nth + 1);
      return { event, nth };
    })
    .sort((a, b) => a.nth - b.nth)
    .map(({ event, nth }) => ({ event, first: nth === 0 }));
}

/** What the slot asks; `null` = every place of this midnight has a source. */
export function wideQuery(slot: Pick<WideSlot, 'moment' | 'index' | 'named'>, events: readonly WideEvent[], hasSource: (eventId: string) => boolean): WideQuery | null {
  const nextYear = String(new Date(slot.moment + 24 * 60 * MIN).getUTCFullYear());
  if (slot.named) {
    const { q, lang, country } = slot.named;
    return { q: q.replace('{y}', nextYear), relevanceLanguage: lang, ...(REGIONS.has(country) ? { regionCode: country } : {}) };
  }
  const open = events.filter((e) => !e.hidden && isSearched(e) && e.moment === slot.moment && !hasSource(e.eventId));
  if (open.length === 0) return null;
  const places = new Map<string, WideEvent[]>();
  for (const e of [...open].sort((a, b) => Number(b.main ?? false) - Number(a.main ?? false) || (a.eventId < b.eventId ? -1 : 1))) {
    for (const lang of languagesOf(e.country)) places.set(lang, [...(places.get(lang) ?? []), ...(e.country && !UNINHABITED.has(e.country) ? [e] : [])]);
  }
  // Languages take turns: the most places per search already asked first.
  const asked = new Map<string, number>();
  const order = [...places.keys()].sort();
  let lang = order[0] as string;
  let turn = 0;
  for (let i = 0; i <= slot.index; i++) {
    lang = order.reduce((best, l) => {
      const v = (x: string) => Math.max(1, places.get(x)?.length ?? 0) / ((asked.get(x) ?? 0) + 1);
      return v(l) > v(best) ? l : best;
    });
    turn = asked.get(lang) ?? 0;
    asked.set(lang, turn + 1);
  }
  const named = byTurns(places.get(lang) ?? []);
  const phrase = (PHRASES[lang] ?? (PHRASES.en as string)).replace('{y}', nextYear);
  const query = (q: string, iso?: string): WideQuery => ({ q, relevanceLanguage: lang === 'zh' ? 'zh-Hans' : lang, ...(iso && REGIONS.has(iso) ? { regionCode: iso } : {}) });
  // The first search of a language is for all its countries and every second one names a place; one country alone is always named.
  const single = new Set(named.map((n) => n.event.country)).size === 1;
  if (named.length === 0 || (!single && turn % 2 === 0)) return query(phrase);
  const k = single ? turn : (turn - 1) / 2;
  const { event, first } = named[k % named.length] as (typeof named)[number];
  const iso = event.country as string;
  const wantsCity = BY_CITY.has(iso) || !first || (k + Math.floor(k / named.length)) % 2 === 1;
  const name = (wantsCity ? cityIn(event, lang) : null) ?? nameIn(iso, lang);
  return query(name ? `${phrase} ${name}` : phrase, iso);
}

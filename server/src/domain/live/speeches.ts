/**
 * The New Year address of a head of state (SPEC-21b, owner 2026-12-30), ring 1 — pure. In many countries it comes minutes
 * before midnight, so it is looked for by name. It is short: it stands with the ordinary TV (`TV_ORDER`), a celebration
 * goes before it and never loses its place to it. The addresses of the presidents of Russia and Belarus are never shown.
 */
import { pattern, plain } from './places';

const SPEECH = pattern([
  'новорічне звернення', 'новорічне привітання', 'новорічне вітання', 'звернення президента', 'привітання президента', 'вітання президента',
  'новогоднее обращение', 'новогоднее поздравление', 'обращение президента', 'поздравление президента', 'обращение главы государства', 'поздравление главы государства',
  'new year address', 'new years address', 'new year speech', 'new years speech', 'new year message', 'new years message', 'presidents address', 'presidential address',
  'mesaj de anul nou', 'mesajul de anul nou', 'mesajul președintelui', 'mesajul președintei', 'discursul președintelui', 'discursul președintei',
  'новогодишно обръщение', 'обръщение на президента', 'новогодишно приветствие',
  'жаңа жылдық құттықтау', 'жаңа жыл құттықтауы', 'президенттің құттықтауы', 'жаңы жылдык куттуктоо', 'президенттин куттуктоосу',
  'yangi yil tabrigi', 'prezident tabrigi', 'табрикоти солинавӣ', 'паёми солинавӣ', 'prezidentin təbriki', 'xalqa müraciəti', 'yeni il təbriki', 'yeni il müraciəti',
  'საახალწლო მიმართვა', 'საახალწლო მილოცვა', 'ամանորյա ուղերձ', 'ամանորյա շնորհավոր', 'шинэ жилийн мэндчилгээ', 'naujametinis sveikinimas', 'jaungada uzruna', 'orędzie noworoczne',
]);
/** With such a word it is a programme the address is only a part of. */
const PROGRAMME = pattern(['концерт', 'шоу', 'огонек', 'огоньк', 'вогник', 'марафон', 'куранти', 'куранты', 'concert', 'show', 'countdown', 'revelion', 'revelionul', 'konsert', 'fireworks']);
/** The leader names the country when the title does not. */
const LEADERS: readonly (readonly [iso: string, name: RegExp])[] = [
  ['UA', pattern(['зеленськ', 'зеленск', 'zelensky', 'zelenskyy', 'zelenskyi', 'zelenskiy'])],
  ['MD', pattern(['maia sandu', 'maiei sandu', 'майя санду', 'майи санду', 'майї санду'])],
  ['KZ', pattern(['токаев', 'тоқаев', 'токаєв', 'tokayev', 'tokaev', 'toqayev'])],
  ['KG', pattern(['жапаров', 'japarov', 'zhaparov'])],
  ['UZ', pattern(['мирзиёев', 'мірзійоєв', 'mirziyoyev'])],
  ['TJ', pattern(['эмомали рахмон', 'эмомалӣ раҳмон', 'emomali rahmon'])],
  ['TM', pattern(['бердымухамедов', 'berdimuhamedow', 'berdimuhamedov'])],
  ['AZ', pattern(['алиев', 'алієв', 'əliyev', 'aliyev'])],
];
const BANNED = new RegExp(
  [
    '(?<!\\p{L})(?:путин|путін)(?!ц)', 'лукашенк', 'лукашэнк', '(?<!\\p{L})(?:putin|lukashenk[oa]|lukashenka|vladimir poutine|loukachenko)(?!\\p{L})',
    'президента (?:россии|рф|росії|российской|російської|беларуси|білорусі|белоруссии|беларусі)', '(?:president of (?:russia|belarus)|(?:russian|belarusian) president)',
  ].join('|'),
  'u',
);
const PRESIDENT = /президент|прэзідэнт|president/u;

/** The title is about an address itself, not a show that has one inside. */
export function isSpeech(title: string | null | undefined): boolean {
  const t = plain(title ?? '');
  return SPEECH.test(t) && !PROGRAMME.test(t);
}

/** The country whose leader the title of an address names. */
export function countryOfLeader(title: string): string | null {
  const t = plain(title);
  return isSpeech(title) ? (LEADERS.find(([, name]) => name.test(t))?.[0] ?? null) : null;
}

/** Putin or Lukashenko in the title: nobody's celebration for us, whoever shows it. */
export const isBannedLeader = (title: string): boolean => BANNED.test(plain(title));

/** An address of «the president» that would stand at Russia or Belarus. */
export const isBannedSpeech = (title: string, country: string | undefined): boolean => (country === 'RU' || country === 'BY') && isSpeech(title) && PRESIDENT.test(plain(title));

/** A search by name at a fixed time: what people of one country watch right before their midnight. */
export interface NamedSearch {
  country: string;
  beforeMin: number;
  /** `{y}` is the coming year. */
  q: string;
  lang: string;
}
export const NAMED_SEARCHES: readonly NamedSearch[] = [
  { country: 'UA', beforeMin: 25, q: 'новорічне привітання президента України {y}', lang: 'uk' },
  { country: 'UA', beforeMin: 8, q: 'новорічне звернення Зеленського {y}', lang: 'uk' },
  { country: 'MD', beforeMin: 10, q: 'mesajul președintei Maia Sandu Anul Nou {y}', lang: 'ro' },
  // The shows of Qazaqstan and Khabar begin at 21:00, three hours before midnight.
  { country: 'KZ', beforeMin: 55, q: 'Жаңа жыл {y} Qazaqstan Хабар тікелей эфир', lang: 'kk' },
  { country: 'KZ', beforeMin: 28, q: 'Казахстан новогодний голубой огонёк {y} прямой эфир', lang: 'ru' },
  { country: 'KZ', beforeMin: 10, q: 'новогоднее поздравление Токаева {y}', lang: 'ru' },
  { country: 'BG', beforeMin: 10, q: 'новогодишно обръщение на президента {y}', lang: 'bg' },
  { country: 'KG', beforeMin: 10, q: 'новогоднее поздравление Жапарова {y}', lang: 'ru' },
  { country: 'UZ', beforeMin: 10, q: 'Prezident Mirziyoyev yangi yil tabrigi {y}', lang: 'uz' },
  { country: 'TJ', beforeMin: 10, q: 'новогоднее поздравление Эмомали Рахмон {y}', lang: 'ru' },
  { country: 'AZ', beforeMin: 10, q: 'Prezident İlham Əliyev yeni il təbriki {y}', lang: 'az' },
  { country: 'GE', beforeMin: 10, q: 'საახალწლო მიმართვა {y}', lang: 'ka' },
  { country: 'AM', beforeMin: 10, q: 'ամանորյա ուղերձ {y}', lang: 'hy' },
];

/** Words and sums of «Опитування» (owner decision 2027-01-01). Pure: the slice only draws them. */
import { SURVEY_ID, SURVEY_MISSING, SURVEY_RATINGS, SURVEY_REASONS, type SurveyBand, type SurveyMissing, type SurveyRating, type SurveyReason } from '@time2fest/contracts';
import type { SurveyRow } from '../survey/store';

export const RATING_TEXT: Record<SurveyRating, string> = {
  ease: 'Зручність сайту',
  mood: 'Атмосфера свята',
  streams: 'Трансляції',
  chat: 'Чат',
  stable: 'Робота без збоїв',
};
export const MISSING_TEXT: Record<SurveyMissing, string> = {
  streams: 'Більше трансляцій з різних країн',
  chat: 'Активніше спілкування в чаті',
  video: 'Краща якість відео',
  features: 'Більше корисних функцій',
  hints: 'Зрозуміліші підказки',
  games: 'Більше ігор і розваг',
  nothing: 'Усього вистачило',
};
export const REASON_TEXT: Record<SurveyReason, string> = {
  time: 'Не було часу',
  unclear: 'Не зрозуміло, що тут робити',
  stream: 'Не знайшлось потрібної трансляції',
  broken: 'Щось не працювало',
  boring: 'Було нецікаво',
};
export const GROUP_TEXT: Record<SurveyRow['group'], string> = { pass: 'Купили пас', quiet: 'Не купували, 0-1 штамп', active: 'Не купували, решта', free: 'Не купували пас' };
const BAND_TEXT: Record<SurveyBand, string> = { '0': '0', '1': '1', '2': '2-5', '6': '6-15', '16': '16 і більше' };
/** An anonymous answer knows only the band; in a spreadsheet «2-5» must not become a date. */
export const stampsText = (v: SurveyRow['stamps']) => (v === null ? 'невідомо' : typeof v === 'number' ? String(v) : BAND_TEXT[v]);
export const whoText = (r: Pick<SurveyRow, 'anonymous' | 'nick'>) => (r.anonymous ? 'Анонімно' : (r.nick ?? '-'));
export const bought = (r: SurveyRow) => r.group === 'pass';
export const CAMPAIGN_TEXT: Record<string, string> = { [`survey:${SURVEY_ID}`]: 'Листів з опитуванням', [`gift:${SURVEY_ID}`]: 'Листів про подарунки' };

export interface Totals {
  count: number;
  ratings: { key: SurveyRating; average: number | null; votes: number }[];
  missing: { key: SurveyMissing; n: number }[];
  reasons: { key: SurveyReason; n: number }[];
  worth: { yes: number; no: number };
}

export function totalsOf(rows: readonly SurveyRow[]): Totals {
  const counted = <K extends string>(keys: readonly K[], pick: (r: SurveyRow) => readonly K[]) =>
    keys.map((key) => ({ key, n: rows.filter((r) => pick(r).includes(key)).length })).sort((a, b) => b.n - a.n);
  return {
    count: rows.length,
    ratings: SURVEY_RATINGS.map((key) => {
      const votes = rows.flatMap((r) => r.answers.ratings[key] ?? []);
      return { key, votes: votes.length, average: votes.length ? Math.round((votes.reduce((a, b) => a + b, 0) / votes.length) * 10) / 10 : null };
    }),
    missing: counted(SURVEY_MISSING, (r) => r.answers.missing),
    reasons: counted(SURVEY_REASONS, (r) => r.answers.reasons),
    worth: { yes: rows.filter((r) => r.answers.passWorth === true).length, no: rows.filter((r) => r.answers.passWorth === false).length },
  };
}

export const worthText = (v: boolean | null) => (v === null ? '' : v ? 'Так' : 'Ні');
const when = (at: number) => new Date(at).toISOString().slice(0, 16).replace('T', ' ');

/** A cell a spreadsheet would run as a formula gets an apostrophe. */
const cell = (v: string | number) => {
  const s = String(v);
  return `"${(typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

/** The whole table for Excel: with a byte-order mark, or Ukrainian opens as garbage. */
export function surveyCsv(rows: readonly SurveyRow[]): string {
  const head = ['Час (UTC)', 'Ім’я', 'Пошта', 'Штампів', 'Група', 'Мова', ...SURVEY_RATINGS.map((k) => RATING_TEXT[k]), 'Чого не вистачило', 'Щось інше', 'Чому недовго', 'Пас вартий грошей', 'Побажання'];
  const lines = rows.map(({ answers: a, ...r }) => [
    r.anonymous ? when(r.at).slice(0, 10) : when(r.at),
    whoText(r),
    r.email ?? '',
    typeof r.stamps === 'number' ? r.stamps : `${stampsText(r.stamps)} шт.`,
    GROUP_TEXT[r.group],
    r.locale,
    ...SURVEY_RATINGS.map((k) => a.ratings[k] ?? ''),
    a.missing.map((k) => MISSING_TEXT[k]).join('; '),
    a.missingOther,
    a.reasons.map((k) => REASON_TEXT[k]).join('; '),
    worthText(a.passWorth),
    a.wish,
  ]);
  return `\ufeff${[head, ...lines].map((l) => l.map(cell).join(',')).join('\r\n')}\r\n`;
}

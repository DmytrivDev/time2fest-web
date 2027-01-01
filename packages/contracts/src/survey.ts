/**
 * «Допоможи зробити Time2Fest кращим» (owner decision 2027-01-01): the survey `/survey/`. Anybody may answer without signing in, and
 * then the answer is anonymous; an account may tick «Надіслати анонімно». An anonymous answer keeps no account, language or hour:
 * only whether the person bought the pass and how many stamps, as a band. A letter names both in its link (`#pass-16`), the same link
 * for everybody in the band, so it points at nobody.
 */
export const SURVEY_ID = 'nye-2027';
export const SURVEY_PATH = '/api/survey';
export const SURVEY_OPEN_PATH = '/api/survey/open';
/** «До 10 січня» everywhere: the end of 10 January at UTC-12. */
export const SURVEY_CLOSES_AT = Date.UTC(2027, 0, 11, 12);

export const SURVEY_RATINGS = ['ease', 'mood', 'streams', 'chat', 'stable'] as const;
export const SURVEY_MISSING = ['streams', 'chat', 'video', 'features', 'hints', 'games', 'nothing'] as const;
/** Only for accounts with no pass and at most one stamp. */
export const SURVEY_REASONS = ['time', 'unclear', 'stream', 'broken', 'boring'] as const;
export const SURVEY_TEXT_MAX = 2_000;
export const SURVEY_OTHER_MAX = 300;

export type SurveyRating = (typeof SURVEY_RATINGS)[number];
export type SurveyMissing = (typeof SURVEY_MISSING)[number];
export type SurveyReason = (typeof SURVEY_REASONS)[number];
/** How many stamps, as an anonymous answer keeps it: the number a band starts from (0, 1, 2-5, 6-15, 16 and more). */
export const SURVEY_BANDS = ['0', '1', '2', '6', '16'] as const;
export type SurveyBand = (typeof SURVEY_BANDS)[number];
export const surveyBandOf = (stamps: number): SurveyBand => [...SURVEY_BANDS].reverse().find((b) => stamps >= Number(b)) ?? '0';

/** What is known of a person who is not named. `stamps: null` - opened without a letter. */
export interface SurveyFrom {
  pass: boolean;
  stamps: SurveyBand | null;
}
export const surveyHashOf = (pass: boolean, stamps: number) => `#${pass ? 'pass' : 'free'}-${surveyBandOf(stamps)}`;
export function parseSurveyHash(hash: string | null | undefined): SurveyFrom | null {
  const m = /^#(pass|free)-(\d+)$/.exec(hash ?? '');
  const stamps = SURVEY_BANDS.find((b) => b === m?.[2]);
  return m && stamps ? { pass: m[1] === 'pass', stamps } : null;
}
export const surveyGroupFrom = (f: SurveyFrom): SurveyGroup => (f.pass ? 'pass' : f.stamps === '0' || f.stamps === '1' ? 'quiet' : 'active');

/** `pass` - bought the pass; `quiet` - no pass, 0-1 stamps; `active` - everybody else. */
export const SURVEY_GROUPS = ['pass', 'quiet', 'active'] as const;
export type SurveyGroup = (typeof SURVEY_GROUPS)[number];

export interface SurveyAnswers {
  ratings: Partial<Record<SurveyRating, number>>;
  missing: SurveyMissing[];
  missingOther: string;
  reasons: SurveyReason[];
  /** «Пас був вартий своїх грошей?»; `null` - not asked or not answered. */
  passWorth: boolean | null;
  wish: string;
}

export interface SurveyView {
  group: SurveyGroup;
  /** Signed in: the answer is tied to the account unless «Надіслати анонімно» is ticked. Otherwise it is always anonymous. */
  account: boolean;
  /** The account has already sent its answers; sending again replaces them. */
  answered: boolean;
}

/** Nothing chosen and nothing written: there is nothing to send. */
export function isSurveyEmpty(a: SurveyAnswers): boolean {
  return (
    Object.keys(a.ratings).length === 0 && a.missing.length === 0 && a.reasons.length === 0 && a.passWorth === null && a.missingOther.trim() === '' && a.wish.trim() === ''
  );
}

export function parseSurveyView(v: unknown): SurveyView | null {
  const r = v as { group?: unknown; account?: unknown; answered?: unknown } | null;
  const group = SURVEY_GROUPS.find((g) => g === r?.group);
  return group && typeof r?.account === 'boolean' && typeof r.answered === 'boolean' ? { group, account: r.account, answered: r.answered } : null;
}

export function parseSurveySaved(v: unknown): { saved: true } | null {
  return (v as { saved?: unknown } | null)?.saved === true ? { saved: true } : null;
}

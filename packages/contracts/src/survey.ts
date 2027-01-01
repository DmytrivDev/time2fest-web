/**
 * «Допоможи зробити Time2Fest кращим» (owner decision 2027-01-01): the survey `/survey/` behind a personal link of a letter.
 * The link carries an opaque token in the URL fragment (`#t=…`), so it never reaches a server log or an analytics script; the page
 * sends it in the body of a POST. The server finds the account and the questions for it from the token alone.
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
  /** The account has already sent its answers; sending again replaces them. */
  answered: boolean;
}

export const isSurveyToken = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{40,512}$/.test(v);

/** Nothing chosen and nothing written: there is nothing to send. */
export function isSurveyEmpty(a: SurveyAnswers): boolean {
  return (
    Object.keys(a.ratings).length === 0 && a.missing.length === 0 && a.reasons.length === 0 && a.passWorth === null && a.missingOther.trim() === '' && a.wish.trim() === ''
  );
}

export function parseSurveyView(v: unknown): SurveyView | null {
  const r = v as { group?: unknown; answered?: unknown } | null;
  const group = SURVEY_GROUPS.find((g) => g === r?.group);
  return group && typeof r?.answered === 'boolean' ? { group, answered: r.answered } : null;
}

export function parseSurveySaved(v: unknown): { saved: true } | null {
  return (v as { saved?: unknown } | null)?.saved === true ? { saved: true } : null;
}

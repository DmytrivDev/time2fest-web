/**
 * Посилання опитування з листа: `/survey/#pass-16` - чи був пас і проміжок кількості штампів (рішення власника 2027-01-01).
 * Воно спільне для всіх з такими даними, тож нікого не називає. Вкладка пам'ятає його: зміна мови губить `#…`.
 */
import { parseSurveyHash, type SurveyFrom } from '@time2fest/contracts';
import { safeGet, safeSet } from '@/lib/storage/safe';

export const SURVEY_FROM_KEY = 't2f:survey-from';

export function surveyFrom(): SurveyFrom {
  const own = parseSurveyHash(window.location.hash);
  if (own) safeSet('session', SURVEY_FROM_KEY, window.location.hash);
  return own ?? parseSurveyHash(safeGet('session', SURVEY_FROM_KEY)) ?? { pass: false, stamps: null };
}

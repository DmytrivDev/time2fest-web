/** Опитування після свята (`/survey/`): відкрити за токеном з листа й надіслати відповіді. Входу не потребує. */
import type { SurveyAnswers, SurveyView } from '@time2fest/contracts';
import { fail, type ApiResult } from '../result';
import { getService } from '../services';

export function openSurvey(token: string): Promise<ApiResult<SurveyView>> {
  return getService('profile').openSurvey?.(token) ?? Promise.resolve(fail('unavailable'));
}

export function sendSurvey(token: string, locale: string, answers: SurveyAnswers): Promise<ApiResult<void>> {
  return getService('profile').sendSurvey?.(token, locale, answers) ?? Promise.resolve(fail('unavailable'));
}

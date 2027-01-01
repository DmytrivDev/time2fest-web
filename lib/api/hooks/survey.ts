/** Опитування після свята (`/survey/`): відкрити й надіслати відповіді. Входу не потребує; без нього відповідь анонімна. */
import type { SurveyAnswers, SurveyFrom, SurveyView } from '@time2fest/contracts';
import { fail, type ApiResult } from '../result';
import { getService } from '../services';

export function openSurvey(from: SurveyFrom): Promise<ApiResult<SurveyView>> {
  return getService('profile').openSurvey?.(from) ?? Promise.resolve(fail('unavailable'));
}

export function sendSurvey(from: SurveyFrom, anonymous: boolean, locale: string, answers: SurveyAnswers): Promise<ApiResult<void>> {
  return getService('profile').sendSurvey?.(from, anonymous, locale, answers) ?? Promise.resolve(fail('unavailable'));
}

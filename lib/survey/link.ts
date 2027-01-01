/**
 * Особисте посилання опитування `/survey/#t=<токен>` (рішення власника 2027-01-01). Лічильники беруть повну адресу сторінки,
 * тому інлайн-скрипт стоїть у `<head>` ПЕРЕД тегом Google: забирає токен з адреси й тримає його в пам'яті сторінки та в
 * `sessionStorage` (перезавантаження, зміна мови).
 */
import { isSurveyToken } from '@time2fest/contracts';
import { safeGet, safeSet } from '@/lib/storage/safe';

export const SURVEY_TOKEN_KEY = 't2f:survey-token';

declare global {
  interface Window {
    __t2fSurvey?: string;
  }
}

export const SURVEY_LINK_SCRIPT = `(function(){try{var m=/^#t=(.+)$/.exec(location.hash);if(!m||!/\\/survey\\/?$/.test(location.pathname))return;
window.__t2fSurvey=m[1];history.replaceState(history.state,'',location.pathname+location.search);sessionStorage.setItem('${SURVEY_TOKEN_KEY}',m[1]);}catch(e){}})();`;

/** Токен цієї вкладки; новий лист, відкритий у ній же, замінює попередній. */
export function surveyToken(): string | null {
  const hash = /^#t=(.+)$/.exec(window.location.hash)?.[1];
  if (hash) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  const token = hash ?? window.__t2fSurvey ?? safeGet('session', SURVEY_TOKEN_KEY);
  if (!isSurveyToken(token)) return null;
  window.__t2fSurvey = token;
  safeSet('session', SURVEY_TOKEN_KEY, token);
  return token;
}

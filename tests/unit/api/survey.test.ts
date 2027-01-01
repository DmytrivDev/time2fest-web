// Опитування після свята (рішення власника 2027-01-01): токен зникає з адреси до лічильників і лишається у вкладці; адаптер
// `http` шле його лише тілом запиту; відмови сервера доходять до сторінки з кодом.
import { beforeEach, describe, expect, it } from 'vitest';
import type { SurveyAnswers } from '@time2fest/contracts';
import { createHttpProfile, type ProfileFetch } from '@/lib/api/http/profile';
import { SURVEY_LINK_SCRIPT, SURVEY_TOKEN_KEY, surveyToken } from '@/lib/survey/link';

const TOKEN = 'a'.repeat(60);
const answers: SurveyAnswers = { ratings: { ease: 5 }, missing: [], missingOther: '', reasons: [], passWorth: null, wish: '' };
const runScript = () => new Function(SURVEY_LINK_SCRIPT)();

describe('посилання', () => {
  beforeEach(() => {
    sessionStorage.clear();
    delete window.__t2fSurvey;
  });

  it('скрипт у head прибирає токен з адреси, сторінка бере його з вкладки', () => {
    window.history.replaceState(null, '', `/uk/survey/?fm=1#t=${TOKEN}`);
    runScript();
    expect(window.location.href).toMatch(/\/uk\/survey\/\?fm=1$/);
    delete window.__t2fSurvey;
    expect(surveyToken()).toBe(TOKEN);
  });

  it('інші сторінки не чіпає; без токена чи з битим - null', () => {
    window.history.replaceState(null, '', `/uk/pass/#t=${TOKEN}`);
    runScript();
    expect(window.location.hash).toBe(`#t=${TOKEN}`);
    window.history.replaceState(null, '', '/uk/survey/');
    expect(surveyToken()).toBeNull();
    window.history.replaceState(null, '', '/uk/survey/#t=<b>');
    expect(surveyToken()).toBeNull();
    expect(sessionStorage.getItem(SURVEY_TOKEN_KEY)).toBeNull();
  });
});

describe('http', () => {
  const svc = (status: number, json: unknown, calls: unknown[] = []) => {
    const fetch: ProfileFetch = async (url, init) => {
      calls.push([url, init.method, init.body && JSON.parse(init.body)]);
      return { ok: status < 400, status, json: async () => json };
    };
    return createHttpProfile({ fetch });
  };

  it('адреси й тіла', async () => {
    const calls: unknown[] = [];
    expect(await svc(200, { ok: true, value: { group: 'pass', answered: true } }, calls).openSurvey!(TOKEN)).toEqual({ ok: true, value: { group: 'pass', answered: true } });
    expect(await svc(200, { ok: true, value: { saved: true } }, calls).sendSurvey!(TOKEN, 'uk', answers)).toEqual({ ok: true, value: undefined });
    expect(calls).toEqual([
      ['/api/survey/open', 'POST', { token: TOKEN }],
      ['/api/survey', 'POST', { token: TOKEN, locale: 'uk', answers }],
    ]);
  });

  it('відмови й чужа відповідь - не успіх', async () => {
    expect(await svc(409, { ok: false, error: { code: 'conflict', reason: 'closed' } }).openSurvey!(TOKEN)).toMatchObject({ ok: false, error: { code: 'conflict' } });
    expect((await svc(200, { ok: true, value: {} }).sendSurvey!(TOKEN, 'uk', answers)).ok).toBe(false);
  });
});

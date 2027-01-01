// Опитування після свята (рішення власника 2027-01-01): токен зникає з адреси до лічильників і лишається у вкладці; адаптер
// `http` шле його лише тілом запиту; відмови сервера доходять до сторінки з кодом.
import { beforeEach, describe, expect, it } from 'vitest';
import { surveyGroupFrom, surveyHashOf, type SurveyAnswers, type SurveyFrom } from '@time2fest/contracts';
import { createHttpProfile, type ProfileFetch } from '@/lib/api/http/profile';
import { surveyFrom } from '@/lib/survey/link';

const FROM: SurveyFrom = { pass: true, stamps: '6' };
const answers: SurveyAnswers = { ratings: { ease: 5 }, missing: [], missingOther: '', reasons: [], passWorth: null, wish: '' };

describe('посилання', () => {
  beforeEach(() => sessionStorage.clear());
  const at = (url: string) => (window.history.replaceState(null, '', url), surveyFrom());

  it('пас і проміжок штампів - з адреси, далі з вкладки (зміна мови губить #)', () => {
    expect(at('/uk/survey/#pass-16')).toEqual({ pass: true, stamps: '16' });
    expect(at('/survey/')).toEqual({ pass: true, stamps: '16' });
    expect(at('/survey/#free-0')).toEqual({ pass: false, stamps: '0' });
  });

  it('без листа чи з чужим # - нічого не знаємо', () => {
    for (const hash of ['', '#pass', '#pass-3', '#free-<b>']) expect(at(`/uk/survey/${hash}`)).toEqual({ pass: false, stamps: null });
  });

  it('проміжки й запитання', () => {
    expect([0, 1, 2, 5, 6, 15, 16, 40].map((n) => surveyHashOf(false, n))).toEqual(['#free-0', '#free-1', '#free-2', '#free-2', '#free-6', '#free-6', '#free-16', '#free-16']);
    expect([FROM, { pass: false, stamps: '1' as const }, { pass: false, stamps: '2' as const }, { pass: false, stamps: null }].map(surveyGroupFrom)).toEqual(['pass', 'quiet', 'active', 'active']);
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
    expect(await svc(200, { ok: true, value: { group: 'pass', account: true, answered: true } }, calls).openSurvey!(FROM)).toEqual({ ok: true, value: { group: 'pass', account: true, answered: true } });
    expect(await svc(200, { ok: true, value: { saved: true } }, calls).sendSurvey!(FROM, true, 'uk', answers)).toEqual({ ok: true, value: undefined });
    expect(calls).toEqual([
      ['/api/survey/open', 'POST', { from: FROM }],
      ['/api/survey', 'POST', { from: FROM, anonymous: true, locale: 'uk', answers }],
    ]);
  });

  it('відмови й чужа відповідь - не успіх', async () => {
    expect(await svc(409, { ok: false, error: { code: 'conflict', reason: 'closed' } }).openSurvey!(FROM)).toMatchObject({ ok: false, error: { code: 'conflict' } });
    expect((await svc(200, { ok: true, value: {} }).sendSurvey!(FROM, true, 'uk', answers)).ok).toBe(false);
  });
});

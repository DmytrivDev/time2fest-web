import { describe, expect, it } from 'vitest';
import type { SurveyAnswers } from '@time2fest/contracts';
import { surveySendBody } from '@time2fest/contracts/schemas';
import { surveyCsv, totalsOf } from '../../src/admin/surveyText';
import { parseOpsArgs } from '../../src/cli/ops';
import { getsLetter, letterLocale, surveyGroupOf } from '../../src/domain/survey/audience';
import { decodeSurvey, encodeSurvey, surveyKeyOf } from '../../src/domain/survey/link';
import { surveyMail } from '../../src/mail/templates/survey';
import type { SurveyRow } from '../../src/survey/store';

const key = surveyKeyOf('test-secret');
const id = '11111111-2222-4333-8444-555555555555';
const answers: SurveyAnswers = { ratings: { ease: 4 }, missing: ['chat'], missingOther: '', reasons: [], passWorth: true, wish: '=SUM(A1), "так"' };
const row = (p: Partial<SurveyRow> = {}): SurveyRow => ({ nick: 'Олена', email: 'a@example.test', stamps: 2, group: 'pass', locale: 'uk', answers, at: 0, ...p });

describe('survey', () => {
  it('a link opens only with its own key and purpose', () => {
    const token = encodeSurvey(id, key);
    expect(token).not.toContain(id);
    expect(decodeSurvey(token, key)).toBe(id);
    expect(decodeSurvey(token, surveyKeyOf('other'))).toBeNull();
    expect(decodeSurvey(`${token}A`, key)).toBeNull();
    expect(surveySendBody.safeParse({ token, locale: 'uk', answers }).success).toBe(true);
  });

  it('groups, letters and languages', () => {
    const none = { bought: false, anyPass: false };
    expect([0, 1, 2].map((stamps) => surveyGroupOf({ ...none, stamps }))).toEqual(['quiet', 'quiet', 'active']);
    expect(surveyGroupOf({ bought: false, anyPass: true, stamps: 0 })).toBe('active');
    expect(getsLetter('pass', { bought: true, anyPass: true, stamps: 1 })).toBe(false);
    expect(getsLetter('quiet', { bought: false, anyPass: true, stamps: 0 })).toBe(false);
    expect([letterLocale('fr', 'UA'), letterLocale(null, 'UA'), letterLocale(null, 'MX'), letterLocale(null, 'IN'), letterLocale(null, null)]).toEqual(['fr', 'uk', 'es', 'en', 'en']);
  });

  it.each(['uk', 'en', 'es', 'fr'])('%s letter: one personal link, unsubscribe by reply, no long dash', (locale) => {
    for (const group of ['quiet', 'pass', 'active'] as const) {
      const m = surveyMail({ id: 'i', from: 'f@example.test', to: 'a@example.test', locale, name: '<b>A</b>', group, stamps: 5, token: 'tok', siteUrl: 'https://time2fest.com' });
      expect(m.text).toContain(`https://time2fest.com${locale === 'en' ? '' : `/${locale}`}/survey/#t=tok`);
      expect(m.html.match(/<a /g)).toHaveLength(1);
      expect(m.html).not.toMatch(/<b>|<img|—/);
      expect(m.headers['List-Unsubscribe']).toContain('mailto:');
    }
  });

  it('totals and the file for a spreadsheet', () => {
    const t = totalsOf([row(), row({ answers: { ...answers, ratings: { ease: 1 }, passWorth: false } })]);
    expect(t.ratings[0]).toEqual({ key: 'ease', average: 2.5, votes: 2 });
    expect(t.ratings[1]).toMatchObject({ average: null, votes: 0 });
    expect(t.missing[0]).toEqual({ key: 'chat', n: 2 });
    expect(t.worth).toEqual({ yes: 1, no: 1 });
    const csv = surveyCsv([row()]);
    expect(csv.startsWith('\ufeff')).toBe(true);
    expect(csv).toContain(`"'=SUM(A1), ""так"""`);
  });

  it('ops: a letter goes only with --apply', () => {
    expect(parseOpsArgs(['letters:send', '--letter', 'quiet'])).toEqual({ ok: true, command: { cmd: 'letters:send', letter: 'quiet', apply: false, limit: 80, exclude: [] } });
    expect(parseOpsArgs(['letters:send', '--letter', 'pass', '--apply', '--exclude', id])).toMatchObject({ command: { apply: true, exclude: [id] } });
    for (const bad of [['letters:send'], ['letters:send', '--letter', 'all'], ['letters:send', '--letter', 'pass', '--limit', '500'], ['letters:sample', '--letter', 'pass', '--apply'], ['letters:stop', '--email', 'x']])
      expect(parseOpsArgs(bad).ok).toBe(false);
  });
});

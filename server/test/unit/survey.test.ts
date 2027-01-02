import { describe, expect, it } from 'vitest';
import type { SurveyAnswers } from '@time2fest/contracts';
import { surveySendBody } from '@time2fest/contracts/schemas';
import { surveyCsv, totalsOf } from '../../src/admin/surveyText';
import { parseOpsArgs } from '../../src/cli/ops';
import { getsLetter, letterLocale, surveyGroupOf } from '../../src/domain/survey/audience';
import { surveyMail } from '../../src/mail/templates/survey';
import type { SurveyRow } from '../../src/survey/store';

const id = '11111111-2222-4333-8444-555555555555';
const answers: SurveyAnswers = { ratings: { ease: 4 }, missing: ['chat'], missingOther: '', reasons: [], passWorth: true, wish: '=SUM(A1), "так"' };
const row = (p: Partial<SurveyRow> = {}): SurveyRow => ({ anonymous: false, nick: 'Олена', email: 'a@example.test', stamps: 2, group: 'pass', locale: 'uk', answers, at: 0, ...p });

describe('survey', () => {
  it('an answer names its sender only as a pass and a band of stamps', () => {
    const body = { from: { pass: true, stamps: '16' }, anonymous: true, locale: 'uk', answers };
    expect(surveySendBody.safeParse(body).success).toBe(true);
    for (const bad of [{ ...body, from: { pass: true, stamps: '40' } }, { ...body, from: undefined }, { ...body, anonymous: undefined }, { ...body, token: 'x' }]) expect(surveySendBody.safeParse(bad).success).toBe(false);
  });

  it('groups, letters and languages', () => {
    const none = { bought: false, anyPass: false };
    expect([0, 1, 2].map((stamps) => surveyGroupOf({ ...none, stamps }))).toEqual(['quiet', 'quiet', 'active']);
    expect(surveyGroupOf({ bought: false, anyPass: true, stamps: 0 })).toBe('active');
    expect(getsLetter('pass', { bought: true, anyPass: true, stamps: 1 })).toBe(false);
    expect(getsLetter('quiet', { bought: false, anyPass: true, stamps: 0 })).toBe(false);
    const given = { bought: false, gifted: true, anyPass: true };
    expect([getsLetter('gifted', { ...given, stamps: 2 }), getsLetter('gifted', { ...given, stamps: 1 }), getsLetter('gifted', { ...given, bought: true, stamps: 2 }), getsLetter('gifted', { bought: false, anyPass: true, stamps: 2 })]).toEqual([true, false, false, false]);
    expect([letterLocale('fr', 'UA'), letterLocale(null, 'UA'), letterLocale(null, 'MX'), letterLocale(null, 'IN'), letterLocale(null, null)]).toEqual(['fr', 'uk', 'es', 'en', 'en']);
  });

  it.each(['uk', 'en', 'es', 'fr'])('%s letter: one shared link, anonymous if wanted, unsubscribe by reply, no long dash', (locale) => {
    for (const group of ['quiet', 'pass', 'active'] as const) {
      const m = surveyMail({ id: 'i', from: 'f@example.test', to: 'a@example.test', locale, name: '<b>A</b>', group, pass: group === 'pass', stamps: 5, siteUrl: 'https://time2fest.com' });
      expect(m.text).toContain(`https://time2fest.com${locale === 'en' ? '' : `/${locale}`}/survey/#${group === 'pass' ? 'pass' : 'free'}-2`);
      expect(m.html.match(/<a /g)).toHaveLength(group === 'pass' ? 2 : 1);
      expect(m.text.includes('/my-gifts/')).toBe(group === 'pass');
      // «Без дати» (owner, 2027-01-02): a date stands only in the offer of the pass.
      expect(m.text).not.toMatch(/січня|January|enero|janvier/);
      expect(m.html).not.toMatch(/<b>|<img|—/);
      expect(m.headers['List-Unsubscribe']).toContain('mailto:');
    }
  });

  it('a given pass: the gifts, but no thanks for buying and no question about its price', () => {
    const of = (pass: boolean) => surveyMail({ id: 'i', from: 'f@example.test', to: 'a@example.test', locale: 'en', group: 'pass', pass, stamps: 9, siteUrl: 'https://time2fest.com' }).text;
    expect(of(true)).toContain('special thank you');
    expect(of(false)).not.toContain('special thank you');
    expect(of(false)).toContain('https://time2fest.com/my-gifts/');
    expect(of(false)).toContain('/survey/#free-6');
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
    const anon = surveyCsv([row({ anonymous: true, nick: null, email: null, stamps: '2', group: 'free', locale: '', at: Date.UTC(2027, 0, 2) })]);
    expect(anon).toContain('"2027-01-02","Анонімно","","2-5 шт.","Не купували пас",""');
  });

  it('ops: a letter goes only with --apply', () => {
    expect(parseOpsArgs(['letters:send', '--letter', 'quiet'])).toEqual({ ok: true, command: { cmd: 'letters:send', letter: 'quiet', apply: false, limit: 80, exclude: [] } });
    expect(parseOpsArgs(['letters:send', '--letter', 'pass', '--apply', '--exclude', id])).toMatchObject({ command: { apply: true, exclude: [id] } });
    for (const bad of [['letters:send'], ['letters:send', '--letter', 'all'], ['letters:send', '--letter', 'pass', '--limit', '500'], ['letters:sample', '--letter', 'pass', '--apply'], ['letters:stop', '--email', 'x']])
      expect(parseOpsArgs(bad).ok).toBe(false);
  });
});

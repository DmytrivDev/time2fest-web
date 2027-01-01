import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { newYearMemoryMail } from '../../src/mail/templates/newYearMemory';

const CITIES: Record<string, string[]> = {
  uk: ['Кірітіматі', 'Окленд', 'Сідней', 'Токіо', 'Бангкок', 'Делі', 'Дубай', 'Київ', 'Париж', 'Лондон', 'Ріо-де-Жанейро', 'Нью-Йорк'],
  en: ['Kiritimati', 'Auckland', 'Sydney', 'Tokyo', 'Bangkok', 'Delhi', 'Dubai', 'Kyiv', 'Paris', 'London', 'Rio de Janeiro', 'New York'],
  es: ['Kiritimati', 'Auckland', 'Sídney', 'Tokio', 'Bangkok', 'Delhi', 'Dubái', 'Kyiv', 'París', 'Londres', 'Río de Janeiro', 'Nueva York'],
  fr: ['Kiritimati', 'Auckland', 'Sydney', 'Tokyo', 'Bangkok', 'Delhi', 'Dubaï', 'Kyiv', 'Paris', 'Londres', 'Rio de Janeiro', 'New York'],
};
const ISOS = ['ki', 'nz', 'au', 'jp', 'th', 'in', 'ae', 'ua', 'fr', 'gb', 'br', 'us'];
const mail = (locale: string, n: number) =>
  newYearMemoryMail({
    id: 'id-1', from: 'Time2Fest <noreply@mail.time2fest.com>', to: 'a@example.test', locale, siteUrl: 'https://time2fest.com',
    unsubscribeUrl: 'https://time2fest.com/api/unsubscribe/news?t=TOKEN',
    stamps: CITIES[locale]!.slice(0, n).map((city, i) => ({ city, iso: ISOS[i]! })),
  });

describe('newYearMemoryMail (owner 2027-01-01)', () => {
  it.each(['uk', 'en', 'es', 'fr'])('%s: links, unsubscribe and no long dash', (l) => {
    const m = mail(l, 12);
    const root = `https://time2fest.com${l === 'en' ? '' : `/${l}`}`;
    for (const body of [m.html, m.text]) {
      expect(body).toContain(`${root}/passport/#card`);
      expect(body).toContain(`${root}/pass/`);
      expect(body).toContain('unsubscribe/news?t=TOKEN');
      expect(body).not.toContain('—');
    }
    expect(m.headers['List-Unsubscribe']).toBe('<https://time2fest.com/api/unsubscribe/news?t=TOKEN>');
    expect(m.subject).toContain('12');
    const dir = process.env.T2F_MAIL_OUT;
    if (dir) {
      mkdirSync(dir, { recursive: true });
      for (const n of [2, 12]) writeFileSync(`${dir}/lyst-${l}-${n}.html`, mail(l, n).html);
    }
  });
  it('uk: number forms and the city line', () => {
    expect(mail('uk', 2).text).toContain('У твоєму паспорті 2 штампи: Кірітіматі та Окленд.');
    expect(mail('uk', 12).text).toContain('12 штампів: Кірітіматі, Окленд, Сідней, Токіо та інші.');
  });
});

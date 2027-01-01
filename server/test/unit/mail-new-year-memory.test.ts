import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { newYearMemoryMail } from '../../src/mail/templates/newYearMemory';

const CITIES: Record<string, string[]> = {
  uk: ['Кірітіматі', 'Окленд', 'Сідней', 'Токіо', 'Дубай', 'Київ'],
  en: ['Kiritimati', 'Auckland', 'Sydney', 'Tokyo', 'Dubai', 'Kyiv'],
  es: ['Kiritimati', 'Auckland', 'Sídney', 'Tokio', 'Dubái', 'Kyiv'],
  fr: ['Kiritimati', 'Auckland', 'Sydney', 'Tokyo', 'Dubaï', 'Kyiv'],
};
const mail = (locale: string, n: number, name?: string) =>
  newYearMemoryMail({ id: 'id-1', from: 'Time2Fest <noreply@mail.time2fest.com>', to: 'a@example.test', locale, name, siteUrl: 'https://time2fest.com', cities: CITIES[locale]!.slice(0, n) });

describe('newYearMemoryMail (owner 2027-01-01)', () => {
  it.each(['uk', 'en', 'es', 'fr'])('%s: plain letter, two links, unsubscribe by reply, no long dash', (l) => {
    const m = mail(l, 6, 'Alex <b>');
    const root = `https://time2fest.com${l === 'en' ? '' : `/${l}`}`;
    for (const body of [m.html, m.text]) {
      expect(body).toContain(`${root}/passport/#card`);
      expect(body).toContain(`${root}/pass/`);
      expect(body).not.toContain('—');
    }
    expect(m.html).not.toMatch(/<img|style=|<table|<b>/);
    expect(m.html.match(/<a /g)).toHaveLength(2);
    expect(m.headers['List-Unsubscribe']).toBe('<mailto:support@time2fest.com?subject=stop>');
    expect(m.headers['Reply-To']).toBe('support@time2fest.com');
    expect(m.subject).toContain('6');
    const dir = process.env.T2F_MAIL_OUT;
    if (dir) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(`${dir}/lyst-${l}.html`, mail(l, 6, l === 'uk' ? 'Олена' : 'Olena').html);
      writeFileSync(`${dir}/lyst-${l}.txt`, mail(l, 6, l === 'uk' ? 'Олена' : 'Olena').text);
    }
  });
  it('uk: number forms, the city line and a greeting without a name', () => {
    expect(mail('uk', 2).text).toContain('У твоєму паспорті 2 штампи: Кірітіматі та Окленд.');
    expect(mail('uk', 6).text).toContain('6 штампів: Кірітіматі, Окленд, Сідней, Токіо та інші.');
    expect(mail('uk', 2).text.startsWith('Привіт!\n')).toBe(true);
    expect(mail('es', 2, 'Ana').text.startsWith('¡Hola, Ana!\n')).toBe(true);
  });
});

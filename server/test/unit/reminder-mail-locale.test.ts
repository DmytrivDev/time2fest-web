/** SPEC-19 W50: the reminder letter speaks the account's locale only (no Ukrainian country names in a non-uk letter) and uses the shared frame. */
import { describe, expect, it } from 'vitest';
import { unsubscribeKeyOf } from '../../src/domain/notifications/unsubscribe';
import { reminderMail, reminderMailId } from '../../src/mail/templates/reminder';
import { reminderCountryName } from '../../src/notifications/reminderMail';

const KEY = unsubscribeKeyOf('test-secret');
const CYR = /[\u0400-\u04FF]/;
const catalog = { slug: 'portugal', name: { uk: 'Португалія' } };
const base = { id: reminderMailId(KEY, 's1', '2026-27', 1), from: 'Time2Fest <x@mail.time2fest.com>', to: 'a@t2f.test', unsubscribeUrl: 'https://time2fest.com/api/unsubscribe/reminders?t=abc', siteUrl: 'https://time2fest.com' };
const mailOf = (locale: 'uk' | 'en' | 'es' | 'fr') =>
  reminderMail({ ...base, locale, events: [{ name: reminderCountryName(locale, 'PT', catalog), url: 'https://time2fest.com/country/portugal/?e=e1' }] });

describe('reminder letter language', () => {
  it('country names come from the letter locale, never Ukrainian in a non-uk letter', () => {
    expect(reminderCountryName('uk', 'PT', catalog)).toBe('Португалія');
    expect(reminderCountryName('en', 'PT', catalog)).toBe('Portugal');
    expect(reminderCountryName('es', 'GB', { slug: 'uk', name: { uk: 'Велика Британія' } })).toBe('Reino Unido');
    expect(reminderCountryName('fr', 'PT', catalog)).toBe('Portugal');
    expect(reminderCountryName('en', 'XX', { slug: 'xx', name: { uk: 'Ікс' } })).toBe('xx');
    expect(reminderCountryName('en', 'XX', { slug: 'xx', name: { uk: 'Ікс', en: 'Ex' } })).toBe('Ex');
  });

  it('an en letter (html, text, subject) has no Cyrillic; the uk letter has it', () => {
    const en = mailOf('en');
    expect(`${en.subject}\n${en.text}\n${en.html}`).not.toMatch(CYR);
    expect(en.html).toContain('Portugal');
    expect(en.html).toContain('<table');
    expect(en.html).toContain('Unsubscribe from reminders');
    const uk = mailOf('uk');
    expect(uk.html).toContain('Португалія');
    expect(uk.html).toContain('Відкрити');
  });
});

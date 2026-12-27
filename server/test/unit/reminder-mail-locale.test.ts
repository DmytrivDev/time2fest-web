/** SPEC-19 W50: the reminder letter speaks the account's locale only (no Ukrainian country names in a non-uk letter) and uses the shared frame. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { siteCityName } from '../../src/adapters/cityNames';
import { unsubscribeKeyOf } from '../../src/domain/notifications/unsubscribe';
import { reminderMail, reminderMailId } from '../../src/mail/templates/reminder';
import { reminderCountryName } from '../../src/notifications/reminderMail';

const KEY = unsubscribeKeyOf('test-secret');
const CYR = /[\u0400-\u04FF]/;
const catalog = { slug: 'portugal', name: { uk: 'Португалія' } };
const base = { id: reminderMailId(KEY, 's1', '2026-27', 1), from: 'Time2Fest <x@mail.time2fest.com>', to: 'a@t2f.test', unsubscribeUrl: 'https://time2fest.com/api/unsubscribe/reminders?t=abc', siteUrl: 'https://time2fest.com' };
const mailOf = (locale: 'uk' | 'en' | 'es' | 'fr') =>
  reminderMail({ ...base, locale, events: [{ name: reminderCountryName(locale, 'PT', catalog), url: 'https://time2fest.com/country/portugal/?e=e1', iso: 'PT' }] });

describe('reminder letter language', () => {
  it('country names come from the letter locale, never Ukrainian in a non-uk letter', () => {
    expect(reminderCountryName('uk', 'PT', catalog)).toBe('Португалія');
    expect(reminderCountryName('en', 'PT', catalog)).toBe('Portugal');
    // The stored catalog has `null` for the languages nobody filled in (test night 27.12: no non-uk letter went out).
    const stored = { slug: 'canada', name: { uk: 'Канада', en: null, es: null, fr: null } };
    expect(['uk', 'en', 'es', 'fr'].map((l) => reminderCountryName(l, 'CA', stored))).toEqual(['Канада', 'Canada', 'Canadá', 'Canada']);
    expect(reminderCountryName('es', 'GB', { slug: 'uk', name: { uk: 'Велика Британія' } })).toBe('Reino Unido');
    expect(reminderCountryName('fr', 'PT', catalog)).toBe('Portugal');
    expect(reminderCountryName('en', 'XX', { slug: 'xx', name: { uk: 'Ікс' } })).toBe('xx');
    expect(reminderCountryName('en', 'XX', { slug: 'xx', name: { uk: 'Ікс', en: 'Ex' } })).toBe('Ex');
  });

  it('every city of the schedule has a name in en, es and fr, none of them Cyrillic', () => {
    const { zones } = JSON.parse(readFileSync(new URL('../../../data/schedule.json', import.meta.url), 'utf8')) as { zones: { countries: { cities: { id: string }[] }[] }[] };
    const cities = zones.flatMap((z) => z.countries.flatMap((c) => c.cities));
    expect(cities.length).toBeGreaterThan(290);
    for (const l of ['en', 'es', 'fr'] as const) {
      expect(cities.filter((c) => !siteCityName(l, c.id) || CYR.test(siteCityName(l, c.id)!)).map((c) => c.id), l).toEqual([]);
    }
    expect(siteCityName('es', 'new-york')).toBe('Nueva York');
    expect(siteCityName('en', 'nowhere')).toBeUndefined();
  });

  it('an en letter (html, text, subject) has no Cyrillic; the uk letter has it', () => {
    const en = mailOf('en');
    expect(`${en.subject}\n${en.text}\n${en.html}`).not.toMatch(CYR);
    expect(en.html).toContain('Portugal');
    expect(en.html).toContain('<table');
    expect(en.html).toContain('Unsubscribe from reminders');
    const uk = mailOf('uk');
    expect(uk.html).toContain('Португалія');
    expect(uk.html).toContain('Відкрити кімнату країни');
  });

  const rooms = { uk: 'Відкрити кімнату країни', en: 'Open the country room', es: 'Abrir la sala del país', fr: 'Ouvrir la salle du pays' } as const;
  const informal = { uk: 'твого списку', en: 'your list', es: 'tu lista', fr: 'ta liste' } as const;
  const formal = /Ви |вашого|vuestra|su lista|votre|vous /;
  it.each(['uk', 'en', 'es', 'fr'] as const)('%s: frame C, absolute flag, 15 minutes, plate with the time, informal', (locale) => {
    const m = reminderMail({ ...base, locale, midnightMs: Date.UTC(2026, 11, 31, 15, 0), events: [{ name: 'Japan', url: 'https://time2fest.com/country/japan/?e=e1', iso: 'JP' }] });
    expect(m.html).toContain('src="https://time2fest.com/mail/flags/jp.png"');
    expect(m.html).toContain('background:#121214');
    expect(m.html).toContain('celebrate the world');
    expect(m.html).toContain('background:#FFF8DC'); // the yellowish plate
    expect(m.html).toContain('15:00 UTC');
    expect(m.html).toContain('15');
    expect(`${m.subject}${m.text}`).toContain('15');
    expect(m.html).toContain(rooms[locale]);
    expect(m.text).toContain(informal[locale]);
    expect(m.text).not.toMatch(formal);
    expect(m.subject).toContain('15');
    expect(m.html).toContain(base.unsubscribeUrl);
    expect(m.html).not.toMatch(/background-image/);
  });
  it('the flag URL follows the site origin and is absolute even with a trailing slash', () => {
    const m = reminderMail({ ...base, siteUrl: 'https://staging.time2fest.com/', locale: 'en', events: [{ name: 'Fiji', url: 'u', iso: 'fj' }] });
    expect(m.html).toContain('src="https://staging.time2fest.com/mail/flags/fj.png"');
  });
  it('a city, when given, shows as «місто · 00:00» under the country; the footer has no gendered forms', () => {
    const m = reminderMail({ ...base, locale: 'uk', events: [{ name: 'Японія', url: 'u', iso: 'JP', city: 'Токіо' }] });
    expect(m.html).toContain('Токіо · 00:00');
    expect(m.text).toContain('Токіо · 00:00');
    expect(m.html).toContain('Цей лист прийшов, бо в кабінеті Time2Fest увімкнено нагадування на пошту.');
    expect(m.html).not.toMatch(/\(-ла\)/);
    expect(mailOf('uk').html).not.toContain('· 00:00');
  });
});

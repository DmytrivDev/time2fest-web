import { describe, expect, it } from 'vitest';
import { buildIcs, googleCalendarUrl, hasIcsRoute, icsSlug, icsUrl, outlookCalendarUrl } from '@/lib/prefest/ics';

describe('buildIcs', () => {
  it('подія в UTC з нагадуванням за 15 хв (як нагадування сайту) і екранованим текстом', () => {
    const ics = buildIcs(
      { uid: 'x', title: 'Північ · Париж, Франція', description: 'a;b', startMs: Date.parse('2026-12-31T23:00:00Z') },
      Date.parse('2026-11-17T10:00:00Z'),
    );
    expect(ics).toContain('DTSTART:20261231T230000Z');
    expect(ics).toContain('DTEND:20261231T233000Z');
    expect(ics).toContain('DTSTAMP:20261117T100000Z');
    expect(ics).toContain('SUMMARY:Північ · Париж\\, Франція');
    expect(ics).toContain('DESCRIPTION:a\\;b');
    expect(ics).toContain('TRIGGER:-PT15M');
    expect(ics.split('\r\n')[0]).toBe('BEGIN:VCALENDAR');
  });
});

// Передстарт 1.8: адреси Google / Outlook.com з подією в UTC і адреса `.ics` для iPhone.
describe('адреси календарів', () => {
  const event = {
    uid: 'time2fest-utc+0530-in',
    title: 'Північ · Індія — Time2Fest',
    description: 'Новий рік: Індія. Дивись наживо: time2fest.com',
    // 00:00 1 січня в UTC+5:30 = 18:30 31 грудня UTC.
    startMs: Date.parse('2026-12-31T18:30:00Z'),
  };

  it('Google: action=TEMPLATE, dates у UTC (…Z) з кінцем через 30 хв, текст як у файлі', () => {
    const u = new URL(googleCalendarUrl(event));
    expect(u.origin + u.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(u.searchParams.get('action')).toBe('TEMPLATE');
    expect(u.searchParams.get('dates')).toBe('20261231T183000Z/20261231T190000Z');
    expect(u.searchParams.get('text')).toBe(event.title);
    expect(u.searchParams.get('details')).toBe(event.description);
  });

  it('Google: тривалість з `minutes`, перехід через північ UTC', () => {
    const u = new URL(googleCalendarUrl({ ...event, startMs: Date.parse('2026-12-31T23:45:00Z'), minutes: 60 }));
    expect(u.searchParams.get('dates')).toBe('20261231T234500Z/20270101T004500Z');
  });

  it('Outlook.com: compose з startdt / enddt в UTC', () => {
    const u = new URL(outlookCalendarUrl(event));
    expect(u.origin + u.pathname).toBe('https://outlook.live.com/calendar/0/action/compose');
    expect(u.searchParams.get('rru')).toBe('addevent');
    expect(u.searchParams.get('startdt')).toBe('2026-12-31T18:30:00Z');
    expect(u.searchParams.get('enddt')).toBe('2026-12-31T19:00:00Z');
    expect(u.searchParams.get('subject')).toBe(event.title);
    expect(u.searchParams.get('body')).toBe(event.description);
  });

  it('`.ics` для iPhone: шлях /calendar/<slug>.ics (+ → p), час — мілісекунди UTC', () => {
    const u = new URL(icsUrl(event, 'https://time2fest.com/'));
    expect(u.pathname).toBe('/calendar/time2fest-utcp0530-in.ics');
    expect(u.searchParams.get('s')).toBe(String(event.startMs));
    expect(u.searchParams.get('t')).toBe(event.title);
    expect(u.searchParams.get('d')).toBe(event.description);
    expect(icsSlug('time2fest-utc-0530-in')).not.toBe(icsSlug(event.uid));
  });

  it('маршрут `.ics` є лише на хостах Worker-а', () => {
    expect(hasIcsRoute('time2fest.com')).toBe(true);
    expect(hasIcsRoute('www.time2fest.com')).toBe(true);
    expect(hasIcsRoute('t2f-prelaunch.example.workers.dev')).toBe(true);
    expect(hasIcsRoute('localhost')).toBe(false);
    expect(hasIcsRoute('time2fest-web.vercel.app')).toBe(false);
  });
});

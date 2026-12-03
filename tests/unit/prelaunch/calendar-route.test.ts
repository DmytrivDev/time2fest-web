// Передстарт 1.8: маршрут Worker-а `/calendar/<uid>.ics` — подія `text/calendar` для iPhone; вузький вхід.
import { describe, expect, it } from 'vitest';
import { calendar, calendarEventFromUrl } from '../../../workers/prelaunch/src/calendar';

const NOW = Date.parse('2026-12-02T12:00:00Z');
const START = Date.parse('2026-12-31T18:30:00Z');
const link = (q: Record<string, string>, slug = 'time2fest-utcp0530-in') =>
  new URL(`https://time2fest.com/calendar/${slug}.ics?${new URLSearchParams(q).toString()}`);
const ok = { t: 'Північ · Індія — Time2Fest', d: 'Новий рік: Індія. Дивись наживо: time2fest.com', s: String(START) };

describe('calendar route', () => {
  it('200 text/calendar inline з подією в UTC', async () => {
    const res = calendar(new Request(link(ok)), link(ok), NOW);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/calendar; charset=utf-8');
    expect(res.headers.get('Content-Disposition')).toMatch(/^inline;/);
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex');
    const body = await res.text();
    expect(body).toContain('DTSTART:20261231T183000Z');
    expect(body).toContain('DTEND:20261231T190000Z');
    expect(body).toContain('UID:time2fest-utcp0530-in@time2fest.com');
    expect(body).toContain('SUMMARY:Північ · Індія — Time2Fest');
  });

  it('HEAD — без тіла', async () => {
    const res = calendar(new Request(link(ok), { method: 'HEAD' }), link(ok), NOW);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('');
  });

  it('400: сторонні посилання, довгий текст, час поза роком, поганий шлях', () => {
    const bad = [
      link({ ...ok, d: 'Win a prize at evil.example' }),
      link({ ...ok, t: 'https://evil.example' }),
      link({ ...ok, d: 'www.evil' }),
      link({ ...ok, t: 'x'.repeat(121) }),
      link({ ...ok, s: String(NOW + 500 * 86_400_000) }),
      link({ ...ok, s: 'abc' }),
      link({ ...ok, m: '9999' }),
      link({ d: ok.d, s: ok.s }),
      link(ok, 'Bad_Slug'),
    ];
    for (const u of bad) {
      expect(calendarEventFromUrl(u, NOW), u.toString()).toBeNull();
      expect(calendar(new Request(u), u, NOW).status).toBe(400);
    }
  });

  it('405 на POST', () => {
    expect(calendar(new Request(link(ok), { method: 'POST' }), link(ok), NOW).status).toBe(405);
  });
});

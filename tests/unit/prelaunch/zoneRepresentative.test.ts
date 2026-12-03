import { describe, expect, it } from 'vitest';
import { data } from '@/lib/data/load';
import { NEVER_REPRESENT, withoutRuByRepresentatives } from '@/lib/prelaunch/zoneRepresentative';
import { tvTimeline } from '@/lib/tv/tvData';

describe('представник поясу на передстарті (правило власника: Росія й Білорусь не представляють пояс)', () => {
  const before = Date.parse('2026-12-03T12:00:00Z');

  it('режим вечірки: у програмі всіх поясів немає карток Росії й Білорусі; UTC+12 — Фіджі', () => {
    const view = withoutRuByRepresentatives(data);
    const items = tvTimeline(view, before, []);
    const iso = (id: string) => view.eventsById.get(id)?.countryIso ?? '';
    expect(items.filter((it) => NEVER_REPRESENT.has(iso(it.id))).map((it) => it.id)).toEqual([]);
    const plus12 = items.find((it) => view.eventsById.get(it.id)?.zoneId === 'utc+1200');
    expect(plus12 && iso(plus12.id)).toBe('FJ');
    // Пояси не зникли: та сама кількість карток програми, що й без фільтра.
    expect(items.length).toBe(tvTimeline(data, before, []).length);
  });

  it('каталог сайту свята не змінюється', () => {
    expect(withoutRuByRepresentatives(data).eventsBySlot).not.toBe(data.eventsBySlot);
    expect(data.eventsBySlot.some((s) => s.events.some((e) => e.countryIso === 'RU'))).toBe(true);
  });
});

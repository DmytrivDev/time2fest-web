// «Мій графік» до ночі свята (передстарт, 1.12): поясів «зараз»/«далі» немає, точки «Зараз» на мапі теж; у ніч свята —
// як раніше (`zoneState` правил часу).
import { describe, expect, it } from 'vitest';
import { CELEBRATION_LEAD, zoneState } from '@time2fest/rules/time';
import { getData } from '@/lib/data/load';
import { buildSchedulePath } from '@/lib/schedule/schedulePath';
import { isBeforeNight, scheduleZoneState } from '@/lib/schedule/zoneState';

const data = getData();
const ev = (cityId: string) => data.events.find((e) => e.cityId === cityId)!.id;
const first = Math.min(...data.zones.map((z) => z.midnightMs));
const kiribati = data.zones.find((z) => z.midnightMs === first)!;
const firstEvent = data.events.find((e) => e.zoneId === kiribati.id)!.id;

describe('стан поясу в графіку до ночі свята', () => {
  it('за місяць до свята: усі пояси «попереду», без точки «Зараз»', () => {
    const now = first - 30 * 24 * 3600_000;
    expect(isBeforeNight(now, data.zones)).toBe(true);
    for (const z of data.zones) expect(scheduleZoneState(now, z, data.zones)).toBe('future');
    const points = buildSchedulePath([], [firstEvent, ev('london')], data, now);
    expect(points.some((p) => p.current)).toBe(false);
    expect(points.filter((p) => p.planned)).toHaveLength(2);
  });

  it('межа — початок свята (за CELEBRATION_LEAD до першої півночі)', () => {
    expect(isBeforeNight(first - CELEBRATION_LEAD - 1, data.zones)).toBe(true);
    expect(isBeforeNight(first - CELEBRATION_LEAD, data.zones)).toBe(false);
    // «Зараз» - лише з першої півночі (рішення 2026-12-22): до неї Кірітіматі - «Далі».
    expect(scheduleZoneState(first - CELEBRATION_LEAD, kiribati, data.zones)).toBe('next');
    expect(scheduleZoneState(first, kiribati, data.zones)).toBe('live');
  });

  it('у ніч свята (з першої півночі) — як zoneState: стани й точка «Зараз» не змінились', () => {
    for (const iso of ['2026-12-31T10:00:00Z', '2026-12-31T23:38:00Z', '2027-01-01T05:10:00Z']) {
      const now = Date.parse(iso);
      for (const z of data.zones) expect(scheduleZoneState(now, z, data.zones)).toBe(zoneState(now, z, data.zones));
    }
    const now = Date.parse('2026-12-31T23:38:00Z');
    const points = buildSchedulePath([], [ev('london')], data, now);
    expect(points.find((p) => p.id === ev('london'))!.current).toBe(true);
  });
});

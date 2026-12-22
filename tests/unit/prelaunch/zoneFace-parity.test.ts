/**
 * Обличчя поясу — одне джерело (`lib/prelaunch/zoneRepresentative.ts`) для time2fest.com і сайту свята: для кожного з
 * 38 поясів місто й країна однакові в усіх споживачах — ефір «Усе свято» (`airSlots` + `pickSlotEvent`), «Зараз і далі»
 * (`nowNextItems`), режим вечірки сайту свята (`tvTimeline`) і time2fest.com (`withoutRuByRepresentatives` + `tvTimeline`),
 * «Наступний штамп» паспорта (`zoneFaceEvent`), «Наступні півночі» пропозиції пасу (`nextPoints`).
 */
import { describe, expect, it } from 'vitest';
import { getData } from '@/lib/data/load';
import { airSlots, pickSlotEvent } from '@/lib/engine/currentAirEvent';
import { nowNextItems } from '@/lib/live/homeData';
import { nextPoints } from '@/lib/offers/passPath';
import { NEVER_REPRESENT, withoutRuByRepresentatives, zoneRepresentative } from '@/lib/prelaunch/zoneRepresentative';
import { zoneFaceEvent } from '@/lib/scene/kitScene';
import { tvTimeline } from '@/lib/tv/tvData';

const data = getData();
const PRE = Math.min(...data.zones.map((z) => z.midnightMs)) - 3 * 24 * 3_600_000;
const face = (id: string | undefined) => {
  const e = id ? data.eventsById.get(id) : undefined;
  return e ? `${e.countryIso} · ${data.citiesById.get(e.cityId)?.name.uk ?? '?'}` : '—';
};
// Перша картка поясу — його обличчя (далі в «Зараз і далі» можуть іти інші трансляції поясу наживо).
const byZone = (ids: readonly string[]) => {
  const m = new Map<string, string>();
  for (const id of ids) {
    const zoneId = data.eventsById.get(id)!.zoneId;
    if (!m.has(zoneId)) m.set(zoneId, id);
  }
  return m;
};

describe('обличчя поясу: одне джерело в обох станах', () => {
  it('38 поясів', () => expect(data.zones).toHaveLength(38));

  const air = new Map(airSlots(data).map((s) => [s.events[0]!.zoneId, pickSlotEvent(PRE, s.events, data.countriesByIso, data.chainsByEventId)?.event.id]));
  const home = byZone(nowNextItems(data, PRE, []).map((i) => i.id));
  const homeMain = byZone(nowNextItems(data, PRE, [], { liveOthers: true, mainCards: true }).map((i) => i.id));
  const tvFestive = byZone(tvTimeline(data, PRE, []).filter((i) => i.program).map((i) => i.id));
  const tvPrefest = byZone(tvTimeline(withoutRuByRepresentatives(data), PRE, []).filter((i) => i.program).map((i) => i.id));
  const offer = byZone(nextPoints(PRE, 99).map((p) => p.eventId));

  for (const z of data.zones) {
    it(`${z.id}: місто й країна однакові в усіх споживачах`, () => {
      const rep = face(zoneRepresentative(data, z.id)?.id);
      expect(rep).not.toBe('—');
      expect({
        air: face(air.get(z.id)),
        home: face(home.get(z.id)),
        homeMain: face(homeMain.get(z.id)),
        tvFestive: face(tvFestive.get(z.id)),
        tvPrefest: face(tvPrefest.get(z.id)),
        passport: face(zoneFaceEvent(data, z.id)?.id),
        offer: face(offer.get(z.id)),
      }).toEqual({ air: rep, home: rep, homeMain: rep, tvFestive: rep, tvPrefest: rep, passport: rep, offer: rep });
    });
  }

  it('UTC+12 — Фіджі · Сува; Росія й Білорусь не обличчя спільного поясу', () => {
    expect(face(zoneRepresentative(data, 'utc+1200')?.id)).toBe('FJ · Сува');
    for (const z of data.zones) {
      const others = data.events.some((e) => e.zoneId === z.id && e.isMainCelebration && !NEVER_REPRESENT.has(e.countryIso));
      if (others) expect(NEVER_REPRESENT.has(zoneRepresentative(data, z.id)!.countryIso), z.id).toBe(false);
    }
  });
});

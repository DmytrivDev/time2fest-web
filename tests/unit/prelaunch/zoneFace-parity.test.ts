/**
 * Обличчя поясу — одне джерело (`lib/prelaunch/zoneRepresentative.ts`) для time2fest.com і сайту свята:
 * - 18 поясів графіка святкувань (`PRELAUNCH_CELEBRATIONS`) — рівно його міста; UTC+12 — Сува; решта — найпопулярніше
 *   головне святкування без Росії й Білорусі (як було);
 * - для кожного з 38 поясів місто й країна однакові в усіх споживачах: ефір (`airSlots` + `pickSlotEvent`),
 *   «Зараз і далі» (`nowNextItems`), режим вечірки сайту свята і time2fest.com (`tvTimeline`), «Наступний штамп»
 *   паспорта в обох станах (`zoneFaceEvent`, `PassportPrelaunch`), «Наступні півночі» пропозиції (`nextPoints`);
 * - обличчя вирішує лише назву й сцену: трансляція іншого міста поясу, коли в обличчя її немає, іде в ефір.
 */
import { describe, expect, it } from 'vitest';
import type { StreamChain, StreamSource } from '@/lib/data/types';
import { getData } from '@/lib/data/load';
import { airSlots, pickSlotEvent } from '@/lib/engine/currentAirEvent';
import { nowNextItems } from '@/lib/live/homeData';
import { nextPoints } from '@/lib/offers/passPath';
import { PRELAUNCH_CELEBRATIONS } from '@/lib/prelaunch/celebrations';
import { NEVER_REPRESENT, ZONE_FACE_CITY, withoutRuByRepresentatives, zoneRepresentative } from '@/lib/prelaunch/zoneRepresentative';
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

/** Обличчя поясів, яких немає в графіку святкувань, — як до цієї зміни (популярність без Росії й Білорусі). */
const UNCHANGED: Record<string, string> = {
  'utc+1345': 'NZ · Чатем',
  'utc+1030': 'AU · Аделаїда',
  'utc+1000': 'AU · Брісбен',
  'utc+0930': 'AU · Дарвін',
  'utc+0845': 'AU · Евкла',
  'utc+0630': 'CC · Кокосові острови',
  'utc+0600': 'BD · Дакка',
  'utc+0545': 'NP · Катманду',
  'utc+0500': 'PK · Карачі',
  'utc+0430': 'AF · Кабул',
  'utc+0330': 'IR · Тегеран',
  'utc-0200': 'BR · Фернанду-ді-Норонья',
  'utc-0330': 'CA · Сент-Джонс',
  'utc-0400': 'BR · Манаус',
  'utc-0700': 'US · Денвер',
  'utc-0900': 'US · Анкоридж',
  'utc-0930': 'PF · Маркізькі острови',
  'utc-1100': 'NU · Алофі',
  'utc-1200': 'UM · Острів Бейкер',
};

describe('обличчя поясу: порядок джерел', () => {
  it('38 поясів: 18 — міста графіка святкувань, UTC+12 — Сува, решта — як було', () => {
    expect(data.zones).toHaveLength(38);
    const expected: Record<string, string> = { ...UNCHANGED, 'utc+1200': 'FJ · Сува' };
    for (const c of PRELAUNCH_CELEBRATIONS) expected[c.zoneId] = `${c.iso} · ${c.city}`;
    expect(Object.keys(expected)).toHaveLength(38);
    expect(Object.fromEntries(data.zones.map((z) => [z.id, face(zoneRepresentative(data, z.id)?.id)]))).toEqual(expected);
  });

  it('міста графіка — за ідентифікатором міста каталогу (назви мовою сторінки — з каталогу)', () => {
    for (const c of PRELAUNCH_CELEBRATIONS) {
      const city = data.citiesById.get(ZONE_FACE_CITY[c.zoneId]!);
      expect(city && { iso: city.countryIso, zone: city.zoneId, uk: city.name.uk }, c.zoneId).toEqual({ iso: c.iso, zone: c.zoneId, uk: c.city });
    }
  });

  it('Росія й Білорусь не обличчя спільного поясу', () => {
    for (const z of data.zones) {
      const others = data.events.some((e) => e.zoneId === z.id && e.isMainCelebration && !NEVER_REPRESENT.has(e.countryIso));
      if (others) expect(NEVER_REPRESENT.has(zoneRepresentative(data, z.id)!.countryIso), z.id).toBe(false);
    }
  });
});

describe('обличчя поясу: однакове в усіх споживачах обох станів', () => {
  const air = new Map(
    airSlots(data).map((s) => [s.events[0]!.zoneId, pickSlotEvent(PRE, s.events, data.countriesByIso, data.chainsByEventId, s.faceId)?.event.id]),
  );
  const home = byZone(nowNextItems(data, PRE, []).map((i) => i.id));
  const homeMain = byZone(nowNextItems(data, PRE, [], { liveOthers: true, mainCards: true }).map((i) => i.id));
  const tvFestive = byZone(tvTimeline(data, PRE, []).filter((i) => i.program).map((i) => i.id));
  const tvPrefest = byZone(tvTimeline(withoutRuByRepresentatives(data), PRE, []).filter((i) => i.program).map((i) => i.id));
  const offer = byZone(nextPoints(PRE, 99).map((p) => p.eventId));

  for (const z of data.zones) {
    it(`${z.id}`, () => {
      const rep = face(zoneRepresentative(data, z.id)?.id);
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
});

describe('обличчя — лише назва й сцена: ефір бере трансляцію', () => {
  const slot = airSlots(data).find((s) => s.events[0]!.zoneId === 'utc-0600')!;
  const chicago = slot.events.find((e) => e.cityId === 'chicago')!;
  const mexico = slot.events.find((e) => e.cityId === 'mexico-city')!;
  const src = (eventId: string, isLive: boolean): StreamChain => ({
    eventId,
    sources: [
      {
        id: `${eventId}-s`, platform: 'youtube', url: 'https://example.test', kind: 'main', title: { uk: 't' }, order: 0,
        status: 'live', embeddable: true, lastChecked: '2026-12-31T00:00:00Z', verified: true, isLive,
      } as StreamSource,
    ],
  });
  const at = slot.midnightMs - 60_000;

  it('обличчя UTC−6 — Мехіко', () => expect(slot.faceId).toBe(mexico.id));

  it('у Мехіко немає трансляції, у Чикаго є — в ефірі Чикаго (підпис — Чикаго)', () => {
    const chains = new Map([[chicago.id, src(chicago.id, true)]]);
    expect(pickSlotEvent(at, slot.events, data.countriesByIso, chains, slot.faceId)?.event.cityId).toBe('chicago');
  });

  it('трансляції є в обох — в ефірі Мехіко', () => {
    const chains = new Map([
      [chicago.id, src(chicago.id, true)],
      [mexico.id, src(mexico.id, true)],
    ]);
    expect(pickSlotEvent(at, slot.events, data.countriesByIso, chains, slot.faceId)?.event.cityId).toBe('mexico-city');
  });

  it('трансляцій немає — Мехіко (обличчя), а не популярніше Чикаго', () => {
    expect(pickSlotEvent(at, slot.events, data.countriesByIso, new Map(), slot.faceId)?.event.cityId).toBe('mexico-city');
  });
});

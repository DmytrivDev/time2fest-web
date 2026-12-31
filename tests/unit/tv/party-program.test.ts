/** Програма режиму вечірки: одне місце на північ (рішення власника 2026-12-30). */
import { describe, expect, it } from 'vitest';
import type { StreamChain, StreamSource } from '@/lib/data/types';
import { getData } from '@/lib/data/load';
import { computeBroadcast } from '@/lib/player/BroadcastController';
import { PARTY_PLACES, partyStops } from '@/lib/tv/partyProgram';
import { tvTimeline } from '@/lib/tv/tvData';

const data = getData();
const MIN = 60_000;
const at = (id: string) => data.eventsById.get(id)!.midnightMs;
const src = (id: string, p: Partial<StreamSource> = {}): StreamSource =>
  ({ id, platform: 'youtube', videoId: id, url: '', kind: 'tv', title: { uk: id }, order: 500, status: 'live', embeddable: true, isLive: true, ...p }) as StreamSource;
const chains = (map: Record<string, StreamSource[]>) => new Map<string, StreamChain>(Object.entries(map).map(([eventId, sources]) => [eventId, { eventId, sources } as StreamChain]));
const air = (now: number, ids: string[] | null, map: Record<string, StreamSource[]> = {}) => computeBroadcast(now, ids, chains(map), data, { facebookConsent: false });
const onScreen = (now: number, ids: string[] | null, map?: Record<string, StreamSource[]>) => air(now, ids, map).current?.event.id;

const TOKYO = 'evt_tokyo_2027';
const SEOUL = 'evt_seoul_2027';

describe('«Усе свято»', () => {
  it('кожне місце списку є в каталозі у своєму поясі', () => {
    expect(Object.keys(PARTY_PLACES).sort()).toEqual(data.zones.map((z) => z.id).sort());
    for (const [zone, { cities }] of Object.entries(PARTY_PLACES)) for (const city of cities) expect(data.events.some((e) => e.cityId === city && e.zoneId === zone), `${zone} ${city}`).toBe(true);
  });

  it('порядок власника, поки трансляцій немає', () => {
    expect(partyStops(data).map((s) => s.events[0]!.cityId)).toEqual([
      'kiritimati', 'chatham', 'auckland', 'suva', 'sydney', 'adelaide', 'brisbane', 'darwin', 'tokyo', 'eucla', 'taipei', 'bangkok', 'yangon', 'dhaka',
      'kathmandu', 'new-delhi', 'almaty', 'kabul', 'dubai', 'tehran', 'doha', 'kyiv', 'paris', 'london', 'praia', 'nuuk', 'rio-de-janeiro', 'st-johns',
      'willemstad', 'new-york', 'mexico-city', 'vancouver', 'los-angeles', 'anchorage', 'marquesas', 'honolulu', 'pago-pago', 'baker-island',
    ]);
  });

  it('Токіо лишається з вебкамерою, навіть коли в Сеулі телеканал; порожнє Токіо перед північчю заступає Сеул', () => {
    const seoul = { [SEOUL]: [src('kbs')] };
    expect(onScreen(at(TOKYO) - 5 * MIN, null, { ...seoul, [TOKYO]: [src('cam', { kind: 'webcam', order: 1000 })] })).toBe(TOKYO);
    expect(onScreen(at(TOKYO) - 5 * MIN, null, seoul)).toBe(SEOUL);
    expect(tvTimeline({ ...data, chainsByEventId: chains(seoul) }, at(TOKYO) - 61 * MIN, []).some((i) => i.id === SEOUL)).toBe(false);
  });

  it('де місце ще не вирішено, виграє краща трансляція', () => {
    const DHAKA = 'evt_dhaka_2027';
    const BISHKEK = 'evt_bishkek_2027';
    const now = at(DHAKA) - 5 * MIN;
    expect(onScreen(now, null, { [BISHKEK]: [src('ktrk')] })).toBe(BISHKEK);
    expect(onScreen(now, null, { [BISHKEK]: [src('ktrk')], [DHAKA]: [src('somoy')] })).toBe(DHAKA);
  });
});

describe('«Мій графік»', () => {
  const mine = ['evt_london_2027', SEOUL, TOKYO];
  it('лише півночі графіка: далі одразу наступна з нього, хоч між ними години', () => {
    expect(onScreen(at(TOKYO) - 20 * 3_600_000, mine)).toBe(SEOUL);
    expect(onScreen(at(TOKYO) + 4 * MIN, mine, { [SEOUL]: [src('kbs')] })).toBe(SEOUL);
    expect(onScreen(at(TOKYO) + 0.9 * MIN, mine)).toBe(SEOUL);
    expect(onScreen(at(TOKYO) + MIN, mine)).toBe('evt_london_2027');
    const after = air(at(TOKYO) + 6 * MIN, mine);
    expect(after.current?.event.id).toBe('evt_london_2027');
    expect(after.next).toBeNull();
    expect(air(at(TOKYO), mine).next?.event.id).toBe('evt_london_2027');
  });
  it('після останньої півночі чужого не вмикає', () => {
    expect(onScreen(at('evt_london_2027') + 5 * 3_600_000, mine)).toBe('evt_london_2027');
  });
  it('порожній графік - «Усе свято»', () => {
    expect(onScreen(at(TOKYO) - MIN, [])).toBe(TOKYO);
  });
});

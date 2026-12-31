/** Вікно кімнати лише з відліком: за хвилину після півночі - наступна північ (власник 2026-12-31). */
import { describe, expect, it } from 'vitest';
import { getData } from '@/lib/data/load';
import type { Dataset, GuestRoomWindow, StreamSource } from '@/lib/data/types';
import { sceneIdOf } from '@/lib/live/sceneId';
import { afterScene } from '@/lib/room/afterScene';

const base = getData();
const MIN = 60_000;
const SUVA = 'evt_suva_2027';
const SYDNEY = 'evt_sydney_2027';
const T = base.eventsById.get(SUVA)!.midnightMs;
const src = (id: string): StreamSource => ({ id, platform: 'youtube', videoId: id, url: '', kind: 'webcam', title: { uk: id }, order: 1000, status: 'live', embeddable: true, isLive: true }) as StreamSource;
const withChains = (map: Record<string, StreamSource[]>): Dataset => ({ ...base, chainsByEventId: new Map(Object.entries(map).map(([eventId, sources]) => [eventId, { eventId, sources }])) });
const win = (slot: number, eventId: string, sourceId = sceneIdOf(eventId), auto = false): GuestRoomWindow => ({ slot, eventId, sourceId, ...(auto ? { auto: true as const } : {}) });

describe('afterScene', () => {
  const empty = withChains({});
  it('сцена: до +1 хв лишається, з +1 хв - сцена наступної півночі', () => {
    const w = win(1, SUVA);
    expect(afterScene(T + MIN - 1, w, [w], empty)).toBeNull();
    expect(afterScene(T + MIN, w, [w], empty)).toEqual({ eventId: SYDNEY, sourceId: sceneIdOf(SYDNEY), auto: true });
  });
  it('у наступному місці вже щось іде - одразу трансляція', () => {
    const w = win(1, SUVA);
    expect(afterScene(T + MIN, w, [w], withChains({ [SYDNEY]: [src('cam')] }))).toEqual({ eventId: SYDNEY, sourceId: 'cam', auto: true });
  });
  it('північ, яка вже є в іншому вікні, не повторюється', () => {
    const [w, other] = [win(1, SUVA), win(2, SYDNEY)];
    const next = afterScene(T + MIN, w, [w, other], empty)!;
    expect(base.eventsById.get(next.eventId)!.midnightMs).toBeGreaterThan(base.eventsById.get(SYDNEY)!.midnightMs);
  });
  it('вікно з трансляцією не чіпаємо; місце, чия трансляція не пішла, - це відлік', () => {
    const live = withChains({ [SUVA]: [src('cam')] });
    expect(afterScene(T + 2 * MIN, win(1, SUVA, 'cam', true), [win(1, SUVA, 'cam', true)], live)).toBeNull();
    expect(afterScene(T + 2 * MIN, win(1, SUVA, 'cam', true), [win(1, SUVA, 'cam', true)], empty)?.eventId).toBe(SYDNEY);
    expect(afterScene(T + 2 * MIN, win(1, SUVA, 'cam'), [win(1, SUVA, 'cam')], empty)).toBeNull();
  });
});

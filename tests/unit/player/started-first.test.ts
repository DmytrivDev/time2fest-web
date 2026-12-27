import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StreamChain, StreamSource } from '@/lib/data/types';
import { isMainLive } from '@/lib/engine/mainCelebration';
import { firstPlayableSource } from '@/lib/engine/sourceStatus';
import { awaitsStart, START_CHECK_MS } from '@/lib/engine/startedFirst';
import { leadingSource, partyRankOfChain, PARTY_SCENE } from '@/lib/live/sourceRank';
import { selectPreferred, selectSource, type PreferredSource } from '@/lib/player/chain';
import { createStallWatch, LEAVING_MS, STALL_BUFFERING_MS, STALL_TIMEOUT_MS } from '@/lib/player/stall';
import type { PlayerSource } from '@/lib/player/types';

const NOW = Date.parse('2026-12-31T12:59:00Z');
const at = (ms: number) => new Date(NOW + ms).toISOString();
const src = (id: string, order: number, extra: Partial<PlayerSource> = {}): PlayerSource => ({
  id, platform: 'youtube', videoId: 'xxxxxxxxxxx', url: 'https://www.youtube.com/watch?v=xxxxxxxxxxx', order, status: 'live', embeddable: true, isLive: true, ...extra,
});
const pick = (sources: PlayerSource[], now = NOW) => {
  const s = selectSource({ slot: 'main', eventId: 'evt', sources, failed: [], facebookConsent: true, now });
  return s.kind === 'source' ? s.source.id : s.kind;
};
const chain = (sources: PlayerSource[]) => ({ eventId: 'evt', sources }) as unknown as StreamChain;
const late = src('main', 1, { status: 'possible', isLive: false });
const tv = src('tv', 500);
const cam = src('cam', 1000);

describe('трансляція, що запізнилась, не затуляє те, що справді йде', () => {
  it('головна «можлива» → грає ТБ, камера; почалась → знову головна', () => {
    expect(pick([late, tv, cam])).toBe('tv');
    expect(pick([late, cam])).toBe('cam');
    expect(pick([src('main', 1), tv, cam])).toBe('main');
  });

  it('час за розкладом щойно настав, сервер ще не перевірив → не перемикаємо; далі без сервера віримо розкладу', () => {
    const due = src('main', 1, { status: 'expected', isLive: false, startsAt: at(-30_000) });
    expect(awaitsStart(due, NOW)).toBe(true);
    expect(pick([due, cam])).toBe('cam');
    expect(pick([due, cam], NOW + START_CHECK_MS)).toBe('main');
  });

  it('нічого іншого не йде → головна, хоч і «можлива»', () => {
    expect(pick([late])).toBe('main');
    expect(firstPlayableSource(chain([late]), NOW)?.id).toBe('main');
  });

  it('Facebook ніхто не перевіряє — його порядок той самий', () => {
    expect(pick([src('fb', 1, { platform: 'facebook', url: 'https://www.facebook.com/video/1', videoId: undefined, status: 'possible' }), cam])).toBe('fb');
  });

  it('ефір, основна трансляція й режим вечірки бачать те саме, що плеєр', () => {
    expect(firstPlayableSource(chain([late, cam]), NOW)?.id).toBe('cam');
    expect(leadingSource(chain([late, src('second', 2), cam]), NOW)?.id).toBe('second');
    expect(partyRankOfChain(chain([late, cam]), NOW, false)).toBe(3);
    expect(partyRankOfChain(chain([]), NOW, false)).toBe(PARTY_SCENE);
    expect(isMainLive(late as unknown as StreamSource, NOW)).toBe(false);
  });
});

describe('головна й сторінка країни: бажана головна трансляція, що запізнилась', () => {
  const run = (sources: PlayerSource[], chain: PreferredSource, failed: string[] = []) => {
    const s = selectPreferred({ slot: 'main', eventId: 'evt', sources, failed, facebookConsent: true, now: NOW }, chain);
    return s.kind === 'source' ? s.source.id : s.kind;
  };
  const main = { preferredSourceId: 'main', waitForPreferred: true };
  it('місця не тримає: одразу грає ТБ; почалась → головна; нічого іншого немає → вона сама', () => {
    expect(run([late, tv, cam], main)).toBe('tv');
    expect(run([src('main', 1), tv, cam], main)).toBe('main');
    expect(run([late], main)).toBe('main');
  });
  it('ще не час → заглушка, як і раніше', () => {
    expect(run([src('main', 1, { status: 'expected', isLive: false, startsAt: at(60_000) }), tv], main)).toBe('waiting');
    expect(run([src('main', 1, { status: 'expected', isLive: false }), tv], main)).toBe('waiting');
  });
  it('вибір людини не підміняємо, поки не відмовив', () => {
    expect(run([late, tv], { ...main, explicit: true })).toBe('main');
    expect(run([late, tv], { ...main, explicit: true }, ['main'])).toBe('tv');
  });
});

describe('сторож: «завантажую» — ще не «грає»', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('пауза старого відео й BUFFERING без PLAYING → провал, один раз довше', () => {
    const onStall = vi.fn();
    const w = createStallWatch(onStall);
    w.arm();
    vi.advanceTimersByTime(40);
    w.paused();
    w.buffering();
    vi.advanceTimersByTime(STALL_TIMEOUT_MS);
    expect(onStall).not.toHaveBeenCalled();
    w.buffering();
    vi.advanceTimersByTime(STALL_BUFFERING_MS - STALL_TIMEOUT_MS);
    expect(onStall).toHaveBeenCalledTimes(1);
  });

  it('заграло, пауза людини → сторож знято; буферизація посеред відео його не вмикає', () => {
    const onStall = vi.fn();
    const w = createStallWatch(onStall);
    w.arm();
    w.clear();
    w.buffering();
    vi.advanceTimersByTime(60_000);
    w.arm();
    vi.advanceTimersByTime(LEAVING_MS);
    w.paused();
    vi.advanceTimersByTime(60_000);
    expect(onStall).not.toHaveBeenCalled();
  });
});

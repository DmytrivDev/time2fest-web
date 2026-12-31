/** Музика сцени (власник 2026-12-31): ефір за годинником, коли грає, коли стихає, і що файли на місці. */
import { existsSync } from 'node:fs';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { midnightPhase } from '@/components/player/SceneMidnight';
import { disableSceneSound, enableSceneSound, resetSceneSoundForTests, sceneSoundOn } from '@/lib/scene/sceneAudio';
import { MUSIC_SEGMENTS, musicFile, musicPosition, sceneMusicState, useSceneMusic, type SceneMusicState } from '@/lib/scene/sceneMusic';

const M = Date.parse('2027-01-01T00:00:00Z');
const at = (ms: number) => sceneMusicState(midnightPhase(M, M + ms));

describe('sceneMusicState', () => {
  it('грає до відліку, мовчить від відліку до кінця салюту, вертається після', () => {
    expect(sceneMusicState(midnightPhase(M, 0))).toBe('off');
    expect(at(-60_000)).toBe('play');
    expect(at(-16_001)).toBe('play');
    expect(at(-16_000)).toBe('fade');
    expect(at(-5_000)).toBe('fade');
    expect(at(10_000)).toBe('fade');
    expect(at(41_000)).toBe('play');
  });
});

describe('ефір', () => {
  it('місце в колі дає годинник, коло замикається', () => {
    expect(musicPosition(0)).toEqual({ segment: 0, offset: 0 });
    expect(musicPosition(25_000)).toEqual({ segment: 2, offset: 5 });
    expect(musicPosition(MUSIC_SEGMENTS * 10_000 + 25_000)).toEqual({ segment: 2, offset: 5 });
    expect(musicFile(MUSIC_SEGMENTS)).toBe('/media/music/000.mp3');
  });
  it('усі шматки лежать у пакеті', () => {
    for (let i = 0; i < MUSIC_SEGMENTS; i++) expect(existsSync(`content/prelaunch${musicFile(i)}`), musicFile(i)).toBe(true);
  });
});

describe('useSceneMusic', () => {
  const ramps: number[] = [];
  const started: { at: number; offset: number }[] = [];
  let live = 0;
  const born = Date.now();
  const param = { value: 0.2, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime: (v: number) => void ramps.push(v) };
  const node = (): unknown => ({ gain: { ...param }, threshold: {}, ratio: {}, connect: (n: unknown) => n });
  class Ctx {
    sampleRate = 8;
    state = 'running';
    destination = {};
    get currentTime() {
      return (Date.now() - born) / 1_000;
    }
    createGain = node;
    createDynamicsCompressor = node;
    createBuffer = () => ({ getChannelData: () => new Float32Array(16) });
    createBufferSource = () => {
      const s = {
        onended: null as null | (() => void),
        connect: (n: unknown) => n,
        start: (when: number, offset = 0) => {
          live++;
          started.push({ at: when, offset });
        },
        stop: () => void live--,
      };
      return s;
    };
    decodeAudioData = async () => ({});
    resume = () => Promise.resolve();
  }
  beforeEach(() => {
    vi.useFakeTimers({ now: born });
    sessionStorage.clear();
    resetSceneSoundForTests();
    ramps.length = 0;
    started.length = 0;
    vi.stubGlobal('AudioContext', Ctx);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it('кнопка вмикає й вимикає; шматки йдуть встик; перед відліком стихає; без сцени мовчить', async () => {
    const h = renderHook(({ s }: { s: SceneMusicState }) => useSceneMusic(s), { initialProps: { s: 'play' as SceneMusicState } });
    await wait(1_000);
    expect(live).toBe(0);
    enableSceneSound();
    await wait(1_500);
    expect(started.length).toBeGreaterThanOrEqual(3);
    expect(started[0]!.offset).toBeGreaterThan(0);
    expect(started[2]!.at - started[1]!.at).toBeCloseTo(10, 3);

    disableSceneSound();
    expect(ramps.at(-1)).toBe(0);
    await wait(600);
    expect(live).toBe(0);
    enableSceneSound();
    await wait(1_500);
    expect(live).toBeGreaterThan(0);

    h.rerender({ s: 'fade' });
    await wait(3_000);
    expect(live).toBeGreaterThan(0);
    await wait(1_500);
    expect(live).toBe(0);
    h.rerender({ s: 'play' });
    await wait(1_500);
    expect(live).toBeGreaterThan(0);

    // Інша вкладка браузера (комп'ютер): грає далі.
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await wait(1_000);
    expect(live).toBeGreaterThan(0);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });

    h.unmount();
    await wait(700);
    expect(live).toBe(0);
  });

  it('вимкнули кнопкою - мовчить і після оновлення сторінки', () => {
    disableSceneSound();
    resetSceneSoundForTests();
    expect(sceneSoundOn()).toBe(false);
    enableSceneSound();
    resetSceneSoundForTests();
    expect(sceneSoundOn()).toBe(true);
  });
});

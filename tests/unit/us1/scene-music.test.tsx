/** Музика сцени (власник 2026-12-31): коли грає, коли стихає, і що файли на місці. */
import { existsSync } from 'node:fs';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { midnightPhase } from '@/components/player/SceneMidnight';
import { disableSceneSound, enableSceneSound, resetSceneSoundForTests, sceneSoundOn } from '@/lib/scene/sceneAudio';
import { SCENE_TRACKS, sceneMusicState, useSceneMusic, type SceneMusicState } from '@/lib/scene/sceneMusic';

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
  it('усі треки лежать у пакеті', () => {
    for (const t of SCENE_TRACKS) expect(existsSync(`content/prelaunch/media/music/${t}.mp3`), t).toBe(true);
  });
});

describe('useSceneMusic', () => {
  const ramps: number[] = [];
  let paused = true;
  const param = { value: 0, setTargetAtTime() {}, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime: (v: number) => void ramps.push(v) };
  const node = (): unknown => ({ gain: param, threshold: {}, ratio: {}, connect: (n: unknown) => n });
  class Ctx {
    currentTime = 0;
    sampleRate = 8;
    state = 'running';
    destination = {};
    createGain = node;
    createDynamicsCompressor = node;
    createMediaElementSource = node;
    createBuffer = () => ({ getChannelData: () => new Float32Array(16) });
    decodeAudioData = () => Promise.reject(new Error('x'));
    resume = () => Promise.resolve();
  }
  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    resetSceneSoundForTests();
    ramps.length = 0;
    vi.stubGlobal('AudioContext', Ctx);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, blob: async () => new Blob(['x']) })));
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => {};
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async () => void (paused = false));
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => void (paused = true));
    vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(() => paused);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it('кнопка вмикає й вимикає; перед відліком стихає; без сцени мовчить', async () => {
    const h = renderHook(({ s }: { s: SceneMusicState }) => useSceneMusic(s), { initialProps: { s: 'play' as SceneMusicState } });
    await wait(2_000);
    expect(paused).toBe(true);
    enableSceneSound();
    await wait(1_500);
    expect(paused).toBe(false);
    expect(ramps.at(-1)).toBeGreaterThan(0);
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/^\/media\/music\/[a-z-]+\.mp3$/));

    disableSceneSound();
    expect(ramps.at(-1)).toBe(0);
    await wait(700);
    expect(paused).toBe(true);
    enableSceneSound();
    await wait(1_500);
    expect(paused).toBe(false);

    h.rerender({ s: 'fade' });
    await wait(3_000);
    expect(ramps.at(-1)).toBe(0);
    expect(paused).toBe(false);
    await wait(1_500);
    expect(paused).toBe(true);
    h.rerender({ s: 'play' });
    await wait(1_500);
    expect(paused).toBe(false);

    h.unmount();
    await wait(700);
    expect(paused).toBe(true);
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

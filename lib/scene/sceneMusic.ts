'use client';

/**
 * Музика сцени відліку (власник 2026-12-31): по колу, поки на місці відео стоїть НАША сцена. Та сама, що в прямому ефірі
 * Time2Fest на YouTube: Kevin MacLeod, CC BY 4.0 (автори - `content/prelaunch/legal/credits.*.md`; збірка треків -
 * `socials/live/music.sh`). Три треки ефіру з Pixabay сюди не входять: їхня ліцензія не дозволяє викладати самі файли.
 *
 * - Вмикає й вимикає та сама кнопка, що й куранти (`sceneAudio`); відео, камера, картка Facebook - музики немає.
 * - Стихає за 4 с до останніх 12 с (далі куранти й салют), вертається після салюту.
 * - Вкладку сховали - пауза.
 *
 * Один `<audio>` на сторінку: iPhone дозволяє грати елементу, який уже грав на жесті людини. Файл качаємо цілком (blob):
 * сервер не віддає частин (`Range`), а Safari без них медіа не грає. Гучність - через `GainNode`: `volume` iPhone не слухає.
 */
import { useEffect } from 'react';
import { sceneAudioContext, sceneSoundOn, subscribeSceneSound } from './sceneAudio';

export const SCENE_TRACKS = [
  'newer-wave',
  'wepa',
  'funky-chunk',
  'raving-energy',
  'paradise-found',
  'upbeat-forever',
  'disco-medusae',
  'happy-bee-surf',
  'delightful-d',
  'arroz-con-pollo',
  'neon-laser-horizon',
  'montauk-point',
  'realizer',
] as const;

/** `play` - грає; `fade` - плавно стихає перед відліком і мовчить до кінця салюту; `off` - музики тут немає. */
export type SceneMusicState = 'play' | 'fade' | 'off';

/** Останні 12 с - куранти: до них музика вже мовчить. */
const QUIET_MS = 12_000;
const FADE_OUT_MS = 4_000;
const FADE_IN_S = 2.5;
const FADE_QUICK_S = 0.5;
/** Сцена може блимнути, поки вантажиться відео: музику починаємо трохи згодом. */
const START_MS = 900;
const RETRY_MS = 15_000;
/** Тихіше за куранти й трансляції: це тло. */
const LEVEL = 0.45;
/** Коротка тиша: на жесті «знайомить» елемент з iPhone, поки трек ще качається. */
const SILENCE = 'data:audio/wav;base64,UklGRiwAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQgAAACAgICAgICAgA==';

export function sceneMusicState(phase: { kind: string; left?: number }): SceneMusicState {
  if (phase.kind === 'count') return (phase.left ?? 0) > QUIET_MS + FADE_OUT_MS ? 'play' : 'fade';
  if (phase.kind === 'final' || phase.kind === 'celebrate') return 'fade';
  return phase.kind === 'after' ? 'play' : 'off';
}

const scenes = new Map<symbol, SceneMusicState>();
let el: HTMLAudioElement | null = null;
let gain: GainNode | null = null;
let index = -1;
let url: string | null = null;
let ahead: { index: number; blob: Promise<Blob> } | null = null;
let loading = false;
let startTimer: ReturnType<typeof setTimeout> | undefined;
let pauseTimer: ReturnType<typeof setTimeout> | undefined;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let up = false;
let wired = false;

function wanted(): SceneMusicState {
  if (!sceneSoundOn() || document.visibilityState === 'hidden') return 'off';
  const all = [...scenes.values()];
  return all.includes('fade') ? 'fade' : all.includes('play') ? 'play' : 'off';
}

function ramp(to: number, seconds: number) {
  const a = sceneAudioContext();
  if (!a || !gain) return;
  const g = gain.gain;
  const from = g.value;
  g.cancelScheduledValues(a.currentTime);
  g.setValueAtTime(from, a.currentTime);
  g.linearRampToValueAtTime(to, a.currentTime + seconds);
}

function element(): HTMLAudioElement | null {
  const a = sceneAudioContext();
  if (!a) return null;
  if (el) return el;
  el = new Audio();
  el.preload = 'auto';
  gain = a.createGain();
  gain.gain.value = 0;
  a.createMediaElementSource(el).connect(gain).connect(a.destination);
  el.addEventListener('ended', () => {
    if (!url) return; // скінчилась тиша, а не трек
    void load(next(index));
  });
  el.addEventListener('timeupdate', () => {
    if (url && el && el.duration - el.currentTime < 30) fetchAhead(next(index));
  });
  el.src = SILENCE;
  return el;
}

const next = (i: number) => (i + 1) % SCENE_TRACKS.length;

function fetchAhead(i: number): Promise<Blob> {
  if (ahead?.index === i) return ahead.blob;
  const blob = fetch(`/media/music/${SCENE_TRACKS[i]}.mp3`).then((r) => {
    if (!r.ok) throw new Error(String(r.status));
    return r.blob();
  });
  ahead = { index: i, blob };
  blob.catch(() => {
    if (ahead?.blob === blob) ahead = null;
  });
  return blob;
}

/** Поставити трек і, якщо музика ще потрібна, грати. */
async function load(i: number) {
  if (loading) return;
  loading = true;
  index = i;
  try {
    const blob = await fetchAhead(i);
    ahead = null;
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(blob);
    if (el) el.src = url;
  } catch {
    // Мережа чи файл: пробуємо наступний трек згодом.
    if (url) URL.revokeObjectURL(url);
    url = null;
    up = false;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(sync, RETRY_MS);
    return;
  } finally {
    loading = false;
  }
  if (wanted() === 'play') play();
}

/** Відмова `play()` (ще не було жесту) - чекаємо на наступний жест: `wire()`. */
function play() {
  void el?.play().catch(() => {});
}

function sync() {
  const want = wanted();
  if (want === 'play') {
    clearTimeout(pauseTimer);
    pauseTimer = undefined;
    const e = element();
    if (!e) return;
    if (e.paused) play(); // синхронно на жесті: iPhone запам'ятовує дозвіл
    if (up || startTimer) return;
    startTimer = setTimeout(() => {
      startTimer = undefined;
      if (wanted() !== 'play') return;
      up = true;
      if (!url) void load(index < 0 ? Math.floor(Math.random() * SCENE_TRACKS.length) : next(index));
      ramp(LEVEL, FADE_IN_S);
    }, START_MS);
    return;
  }
  clearTimeout(startTimer);
  startTimer = undefined;
  clearTimeout(retryTimer);
  if (!el || el.paused) {
    up = false;
    return;
  }
  // Уже стихає перед відліком - не пришвидшуємо, хіба що звук вимкнули чи сцени не стало.
  if (!up && want === 'fade') return;
  const seconds = want === 'fade' ? FADE_OUT_MS / 1_000 : FADE_QUICK_S;
  up = false;
  ramp(0, seconds);
  clearTimeout(pauseTimer);
  pauseTimer = setTimeout(() => {
    pauseTimer = undefined;
    el?.pause();
  }, seconds * 1_000 + 100);
}

function wire() {
  if (wired) return;
  wired = true;
  subscribeSceneSound(sync);
  document.addEventListener('visibilitychange', sync);
  for (const g of ['pointerup', 'touchend', 'click', 'keydown'] as const)
    window.addEventListener(g, () => scenes.size > 0 && el?.paused !== false && wanted() === 'play' && sync(), { passive: true });
}

/** Сцена каже, чи потрібна їй музика; сцени не стало - музика стихає. */
export function useSceneMusic(state: SceneMusicState) {
  useEffect(() => {
    if (state === 'off') return;
    wire();
    const id = Symbol('scene');
    scenes.set(id, state);
    queueMicrotask(sync);
    return () => {
      scenes.delete(id);
      queueMicrotask(sync);
    };
  }, [state]);
}

'use client';

/**
 * Музика сцени відліку (власник 2026-12-31): безперервний ефір по колу, поки на місці відео стоїть НАША сцена. Треки - з
 * прямого ефіру Time2Fest на YouTube: Kevin MacLeod, CC BY 4.0 (автори - `content/prelaunch/legal/credits.*.md`). Три
 * треки ефіру з Pixabay сюди не входять: їхня ліцензія не дозволяє викладати самі файли.
 *
 * - Ефір, а не плеєр: що звучить, вирішує годинник. Вийшли й вернулись, оновили сторінку - музика вже там, де мала бути.
 * - Коло порізане на шматки по 10 с (`/media/music/NNN.mp3`, 10,25 с: хвіст - перші 0,25 с наступного), вони йдуть
 *   встик через Web Audio. Тому старт швидкий, а сховану вкладку браузер не зупиняє.
 * - Вмикає й вимикає та сама кнопка, що й куранти (`sceneAudio`); відео, камера, картка Facebook - музики немає.
 * - Стихає за 4 с до останніх 12 с (далі куранти й салют), вертається після салюту.
 * - Телефон: сховали сайт - пауза (сайт у кишені не грає). Дві вкладки сайту: грає та, що на екрані, а не обидві.
 */
import { useEffect } from 'react';
import { resumeSceneSound, sceneAudioContext, sceneSoundOn, subscribeSceneSound } from './sceneAudio';

/** Скільки шматків у колі й скільки триває один. */
export const MUSIC_SEGMENTS = 278;
const SEGMENT_S = 10;
/** Шов між шматками - усередині спільної чверті секунди: декодери по-різному зсувають початок mp3. */
const SEAM_FROM_S = 0.1;
const SEAM_TO_S = 0.15;
/** На скільки секунд уперед шматки вже поставлено. */
const AHEAD_S = 25;

/** `play` - грає; `fade` - плавно стихає перед відліком і мовчить до кінця салюту; `off` - музики тут немає. */
export type SceneMusicState = 'play' | 'fade' | 'off';

/** Останні 12 с - куранти: до них музика вже мовчить. */
const QUIET_MS = 12_000;
const FADE_OUT_S = 4;
const FADE_IN_S = 0.8;
const FADE_QUICK_S = 0.4;
/** Сцена може блимнути, поки вантажиться відео: музику починаємо трохи згодом. */
const START_MS = 350;
/** Перехід на іншу сторінку: поки вона малюється, музика не вривається (відео спиняє її одразу). */
const PAGE_CHANGE_MS = 2_500;
/** Тихіше за куранти й трансляції: це тло. */
const LEVEL = 0.45;
/** Музика вже грала в цьому сеансі: після оновлення сторінки пробуємо без нового кліку. */
const PLAYED_KEY = 't2f:session:sceneMusic';

export function sceneMusicState(phase: { kind: string; left?: number }): SceneMusicState {
  if (phase.kind === 'count') return (phase.left ?? 0) > QUIET_MS + FADE_OUT_S * 1_000 ? 'play' : 'fade';
  if (phase.kind === 'final' || phase.kind === 'celebrate') return 'fade';
  return phase.kind === 'after' ? 'play' : 'off';
}

/** Місце в ефірі: який шматок звучить зараз і скільки секунд його вже минуло. */
export function musicPosition(nowMs: number): { segment: number; offset: number } {
  const s = (nowMs / 1_000) % (MUSIC_SEGMENTS * SEGMENT_S);
  const segment = Math.floor(s / SEGMENT_S);
  return { segment, offset: s - segment * SEGMENT_S };
}

export const musicFile = (segment: number) => `/media/music/${String(segment % MUSIC_SEGMENTS).padStart(3, '0')}.mp3`;

const scenes = new Map<symbol, SceneMusicState>();
let gain: GainNode | null = null;
/** Ефір, що йде зараз: з якого моменту `ctx` рахуємо і який шматок ставити наступним. */
let air: { zero: number; dateZero: number; first: number; next: number; loading: boolean; sources: Set<AudioBufferSourceNode>; tick: ReturnType<typeof setInterval> } | null = null;
const buffers = new Map<number, Promise<AudioBuffer>>();
let up = false;
let startTimer: ReturnType<typeof setTimeout> | undefined;
let stopTimer: ReturnType<typeof setTimeout> | undefined;
let pageTimer: ReturnType<typeof setTimeout> | undefined;
let wired = false;
let channel: BroadcastChannel | null = null;
/** Інша вкладка сайту забрала звук; вертаємо, коли ця знову на екрані. */
let yielded = false;

function hiddenPhone() {
  return document.visibilityState === 'hidden' && window.matchMedia?.('(pointer: coarse)').matches;
}

function wanted(): SceneMusicState {
  if (!sceneSoundOn() || yielded || hiddenPhone()) return 'off';
  const all = [...scenes.values()];
  if (all.includes('fade')) return 'fade';
  return all.includes('play') || pageTimer ? 'play' : 'off';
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

/** Шматок ефіру, вже розкодований. Тримаємо лише кілька останніх: один займає близько 3,5 МБ пам'яті. */
function buffer(a: AudioContext, segment: number): Promise<AudioBuffer> {
  const known = buffers.get(segment);
  if (known) return known;
  const b = fetch(musicFile(segment))
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
    .then((data) => a.decodeAudioData(data));
  buffers.set(segment, b);
  b.catch(() => buffers.delete(segment));
  while (buffers.size > 4) buffers.delete(buffers.keys().next().value!);
  return b;
}

/** Поставити наступні шматки: по одному, доки не вистачить на `AHEAD_S`. */
async function feed() {
  const a = sceneAudioContext();
  const on = air;
  if (!a || !on || !gain || on.loading) return;
  // Комп'ютер спав, iPhone відклав звук чи мережа зависла: `ctx` відстав від годинника - ефір ставимо наново.
  const drift = Date.now() / 1_000 - on.dateZero - (a.currentTime - on.zero);
  if (a.state === 'running' && Math.abs(drift) > 2) return restart();
  if (on.zero + (on.next - on.first) * SEGMENT_S > a.currentTime + AHEAD_S) return;
  on.loading = true;
  const n = on.next;
  try {
    const buf = await buffer(a, n % MUSIC_SEGMENTS);
    if (air !== on || !gain) return;
    const at = on.zero + (n - on.first) * SEGMENT_S;
    const late = a.currentTime + 0.02 - at;
    on.next = n + 1;
    if (late < SEGMENT_S) {
      const src = a.createBufferSource();
      const seam = a.createGain();
      src.buffer = buf;
      src.connect(seam).connect(gain);
      if (late < SEAM_FROM_S) {
        seam.gain.setValueAtTime(0, Math.max(at, a.currentTime));
        seam.gain.setValueAtTime(0, at + SEAM_FROM_S);
        seam.gain.linearRampToValueAtTime(1, at + SEAM_TO_S);
      } else seam.gain.setValueAtTime(1, a.currentTime);
      seam.gain.setValueAtTime(1, at + SEGMENT_S + SEAM_FROM_S);
      seam.gain.linearRampToValueAtTime(0, at + SEGMENT_S + SEAM_TO_S);
      if (late > 0) src.start(at + late, late);
      else src.start(at);
      on.sources.add(src);
      src.onended = () => {
        on.sources.delete(src);
        void feed();
      };
    }
  } catch {
    // Мережа чи файл: спробує наступна секунда (`tick`).
    return;
  } finally {
    on.loading = false;
  }
  void feed();
}

function start() {
  const a = sceneAudioContext();
  if (!a) return;
  if (!gain) {
    gain = a.createGain();
    gain.gain.value = 0;
    gain.connect(a.destination);
    a.addEventListener?.('statechange', () => void feed());
  }
  if (!air) {
    const now = Date.now();
    const { segment, offset } = musicPosition(now);
    air = { zero: a.currentTime - offset, dateZero: now / 1_000 - offset, first: segment, next: segment, loading: false, sources: new Set(), tick: setInterval(() => void feed(), 1_000) };
  }
  void feed();
}

function stop() {
  if (!air) return;
  clearInterval(air.tick);
  for (const s of air.sources) {
    s.onended = null;
    s.stop();
  }
  air = null;
}

function restart() {
  stop();
  if (up) start();
}

function sync() {
  const want = wanted();
  if (want === 'play') {
    clearTimeout(stopTimer);
    stopTimer = undefined;
    if (up || startTimer) return;
    // Перший шматок качаємо одразу, грати починаємо, коли сцена втрималась.
    const a = sceneAudioContext();
    if (a) void buffer(a, musicPosition(Date.now() + START_MS).segment).catch(() => {});
    startTimer = setTimeout(() => {
      startTimer = undefined;
      if (wanted() !== 'play') return;
      up = true;
      start();
      ramp(LEVEL, FADE_IN_S);
      channel?.postMessage('mine');
      try {
        sessionStorage.setItem(PLAYED_KEY, '1');
      } catch {
        // без збереження
      }
    }, START_MS);
    return;
  }
  clearTimeout(startTimer);
  startTimer = undefined;
  if (!air) {
    up = false;
    return;
  }
  // Уже стихає перед відліком - не пришвидшуємо, хіба що звук вимкнули чи сцени не стало.
  if (!up && want === 'fade') return;
  const seconds = want === 'fade' ? FADE_OUT_S : FADE_QUICK_S;
  up = false;
  ramp(0, seconds);
  clearTimeout(stopTimer);
  stopTimer = setTimeout(() => {
    stopTimer = undefined;
    stop();
  }, seconds * 1_000 + 50);
}

/** На місці сцени з'явилось відео (плеєр каже сам): музика не чекає кінця переходу між сторінками. */
export function endSceneMusic() {
  if (!pageTimer) return;
  clearTimeout(pageTimer);
  pageTimer = undefined;
  sync();
}

function wire() {
  if (wired) return;
  wired = true;
  subscribeSceneSound(sync);
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel('t2f:scene-music');
    channel.onmessage = () => {
      if (document.visibilityState !== 'hidden') return;
      yielded = true;
      sync();
    };
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      yielded = false;
      if (up) channel?.postMessage('mine');
    }
    sync();
  });
  try {
    if (sessionStorage.getItem(PLAYED_KEY)) resumeSceneSound();
  } catch {
    // без збереження
  }
}

/** Сцена каже, чи потрібна їй музика; сцени не стало - музика стихає. */
export function useSceneMusic(state: SceneMusicState) {
  useEffect(() => {
    if (state === 'off') return;
    wire();
    const id = Symbol('scene');
    const page = location.pathname;
    scenes.set(id, state);
    queueMicrotask(sync);
    return () => {
      scenes.delete(id);
      queueMicrotask(() => {
        if (state === 'play' && up && scenes.size === 0 && location.pathname !== page) {
          clearTimeout(pageTimer);
          pageTimer = setTimeout(() => {
            pageTimer = undefined;
            sync();
          }, PAGE_CHANGE_MS);
        }
        sync();
      });
    };
  }, [state]);
}

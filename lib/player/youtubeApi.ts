/**
 * Тонка обгортка над офіційним YouTube IFrame Player API (research.md 3).
 * - один `YT.Player` на контейнер, створюється один раз;
 * - зміна джерела — `loadVideoById`, не перестворення; той самий `videoId` — нічого не робить;
 * - автозапуск лише без звуку (`autoplay: 1, mute: 1, playsinline: 1`);
 * - `onAutoplayBlocked` → кнопка «Грати» (рішає UI);
 * - `unMute()` викликати лише всередині жесту користувача;
 * - плеєр — з `youtube-nocookie.com` (режим підвищеної приватності): YouTube не ставить cookies, доки людина не
 *   запустить відео; згода на cookies сайту для плеєра не потрібна (рішення 2026-11-02).
 * - запис торішнього свята (демо) грає з позиції `recordingPosition` і перемотується за годинником (`recordingSync`).
 */
import { useGuestStore } from '@/stores/guest';
import { DRIFT_SEC, onRecordingResync, recordingPosition } from './recordingSync';

/**
 * Завантажувач API — копія `https://www.youtube.com/iframe_api` з нашого домену (`scripts/sync_yt_loader.mjs`, оновлюється
 * перед кожною збіркою): оригінал на youtube.com ставить стежувальні cookies YouTube ще до згоди (рішення 2026-11-02).
 */
export const IFRAME_API_SRC = '/yt/iframe_api.js';
/** Домен самого плеєра (iframe): режим підвищеної приватності. */
export const PLAYER_HOST = 'https://www.youtube-nocookie.com';

/** Стани `onStateChange`. */
export const YTState = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

// --- Мінімальні типи офіційного API (лише те, що використовуємо) ---

interface YTEvent<T = unknown> {
  target: YTPlayer;
  data: T;
}

export interface YTPlayer {
  loadVideoById(videoId: string | { videoId: string; startSeconds?: number }): void;
  seekTo?(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime?(): number;
  cueVideoById(videoId: string | { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  mute(): void;
  unMute(): void;
  isMuted(): boolean;
  getVolume?(): number;
  getPlayerState(): number;
  getIframe(): HTMLIFrameElement;
  destroy(): void;
}

interface YTPlayerOptions {
  videoId?: string;
  width?: string | number;
  height?: string | number;
  host?: string;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: (e: YTEvent) => void;
    onStateChange?: (e: YTEvent<number>) => void;
    onError?: (e: YTEvent<number>) => void;
    onAutoplayBlocked?: (e: YTEvent) => void;
  };
}

export interface YTNamespace {
  Player: new (el: HTMLElement | string, opts: YTPlayerOptions) => YTPlayer;
}

declare global {
  interface Window {
    YT?: YTNamespace & { loaded?: number };
    onYouTubeIframeAPIReady?: () => void;
  }
}

/** Запасний завантажувач — оригінал з youtube.com (ставить cookies YouTube, тож лише після згоди, див. нижче). */
export const OFFICIAL_IFRAME_API_SRC = 'https://www.youtube.com/iframe_api';
/**
 * Скільки чекати `onYouTubeIframeAPIReady` від кожного завантажувача. Наша копія має зашиту адресу
 * `www-widgetapi.js` з хешем версії: коли YouTube її прибере, копія завантажиться (onerror не буде), а внутрішній
 * скрипт — ні, і без цього таймера обіцянка висіла б вічно.
 */
export const IFRAME_API_TIMEOUT_MS = 8_000;

/**
 * Чи можна підвантажити оригінал з youtube.com: він ставить стежувальні cookies YouTube, тому — лише за згоди на
 * cookies «Реклама» (`consent.marketing`, рішення 2026-11-02: до згоди cookies YouTube не ставимо). Без згоди запасного
 * шляху немає — обіцянка відхиляється, і плеєр показує свій стан помилки.
 */
function officialLoaderAllowed(): boolean {
  try {
    const c = useGuestStore.getState().consent;
    return c.answered === true && c.marketing === true;
  } catch {
    return false;
  }
}

let apiPromise: Promise<YTNamespace> | null = null;
/** Оригінал з youtube.com вставляємо щонайбільше раз на сторінку. */
let officialInjected = false;

/**
 * Завантажує `iframe_api` один раз на сторінку: спершу наша копія; якщо за `IFRAME_API_TIMEOUT_MS` API не готовий
 * або копія не завантажилась — один раз оригінал з youtube.com (якщо дозволяє згода). Не вийшло й так — відмова;
 * вона запам’ятовується до перезавантаження сторінки, щоб наступні джерела ланцюжка не чекали знову по 16 с.
 */
export function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') return Promise.reject(new Error('YouTube IFrame API: лише в браузері'));
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;

  apiPromise = new Promise<YTNamespace>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stage: 'primary' | 'official' = 'primary';
    const finish = (err: Error | null) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      timer = null;
      if (err) reject(err);
      else resolve(window.YT as YTNamespace);
    };
    const inject = (src: string, onFail: () => void) => {
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onerror = onFail;
      document.head.appendChild(script);
      if (timer) clearTimeout(timer);
      timer = setTimeout(onFail, IFRAME_API_TIMEOUT_MS);
    };
    const fail = () => finish(new Error('YouTube IFrame API: не завантажився (копія й оригінал)'));
    const fallback = () => {
      if (settled || stage !== 'primary') return;
      stage = 'official';
      if (officialInjected || !officialLoaderAllowed()) {
        finish(new Error('YouTube IFrame API: копія не спрацювала, оригінал з youtube.com недоступний без згоди'));
        return;
      }
      officialInjected = true;
      // Копія вже поставила `YT = { loading: 1 }` — оригінал побачив би це й нічого не вантажив. `var YT` з класичного
      // скрипта не видаляється, тож лише обнуляємо.
      if (window.YT && !window.YT.Player) (window as { YT?: unknown }).YT = undefined;
      inject(OFFICIAL_IFRAME_API_SRC, fail);
    };

    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (window.YT?.Player) finish(null);
      else finish(new Error('YouTube IFrame API: немає YT.Player'));
    };
    inject(IFRAME_API_SRC, fallback);
  });
  return apiPromise;
}

export interface YouTubePlayerHandlers {
  onReady?: () => void;
  onStateChange?: (state: number) => void;
  onError?: (code: number) => void;
  onAutoplayBlocked?: () => void;
}

export interface YouTubePlayerHandle {
  readonly videoId: string | null;
  /** Змінює відео без перестворення і ЗАПУСКАЄ його (loadVideoById); той самий id — нічого не робить. */
  load(videoId: string): void;
  /** Змінює відео без перестворення і НЕ запускає (cueVideoById): кадр готовий, відтворення — лише від `play()`. */
  cue(videoId: string): void;
  play(): void;
  pause(): void;
  mute(): void;
  /** Лише в обробнику жесту користувача (клік, клавіша). */
  unMute(): void;
  isMuted(): boolean;
  /** Чи справді чути: плеєр готовий, без mute і гучність > 0 (кнопки самого YouTube теж це змінюють). */
  isAudible(): boolean;
  getIframe(): HTMLIFrameElement | null;
  destroy(): void;
}

export interface CreatePlayerOptions {
  videoId?: string;
  /** `location.origin` — захист від перехоплення плеєра сторонніми скриптами. */
  origin?: string;
  /** `false` — без автозапуску (політика YouTube: автозапуск лише в одного плеєра на сторінці; вікна кімнати 2–4 стартують від кліку). */
  autoplay?: boolean;
  handlers?: YouTubePlayerHandlers;
}

export interface EmbedIframeOptions {
  videoId?: string;
  origin: string;
  autoplay: boolean;
}

/** iframe плеєра: `referrerpolicy="strict-origin-when-cross-origin"` (без noreferrer), `origin` і `enablejsapi` у src. */
export function createEmbedIframe(o: EmbedIframeOptions): HTMLIFrameElement {
  const params = new URLSearchParams({
    enablejsapi: '1',
    origin: o.origin,
    playsinline: '1',
    mute: '1',
    rel: '0',
    autoplay: o.autoplay ? '1' : '0',
  });
  const el = document.createElement('iframe');
  el.src = `${PLAYER_HOST}/embed/${o.videoId ? encodeURIComponent(o.videoId) : ''}?${params.toString()}`;
  el.referrerPolicy = 'strict-origin-when-cross-origin';
  el.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
  el.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  el.allowFullscreen = true;
  el.width = '100%';
  el.height = '100%';
  el.style.border = '0';
  return el;
}


/**
 * Створює один `YT.Player` у `mount`. `mount` має бути вузлом, яким не керує React:
 * API замінює його на iframe.
 */
export async function createYouTubePlayer(mount: HTMLElement, opts: CreatePlayerOptions = {}): Promise<YouTubePlayerHandle> {
  const YT = await loadYouTubeIframeApi();
  const handlers = opts.handlers ?? {};
  let currentId: string | null = opts.videoId ?? null;
  let ready = false;
  let pending: { id: string; mode: 'load' | 'cue' } | null = null;
  let destroyed = false;

  /** Запис — завантажити з позиції годинника; звичайне відео — як є. */
  const loadAt = (videoId: string) => {
    const pos = recordingPosition(videoId);
    player.loadVideoById(pos ? { videoId, startSeconds: Math.floor(pos.seconds) } : videoId);
  };
  const cueAt = (videoId: string) => {
    const pos = recordingPosition(videoId);
    player.cueVideoById(pos ? { videoId, startSeconds: Math.floor(pos.seconds) } : videoId);
  };
  /** Перемотати запис до годинника, якщо розійшлися (стрибок часу, пауза, буферизація). */
  const resync = (force: boolean) => {
    if (destroyed || !ready || !currentId) return;
    const pos = recordingPosition(currentId);
    if (!pos || typeof player.seekTo !== 'function') return;
    if (pos.mode === 'replay' && !force) return;
    const cur = typeof player.getCurrentTime === 'function' ? player.getCurrentTime() : NaN;
    if (force || !Number.isFinite(cur) || Math.abs(cur - pos.seconds) > DRIFT_SEC) player.seekTo(pos.seconds, true);
  };

  // Вбудовування через власний iframe (задокументована форма YT.Player(iframe)): Referer передається політикою
  // `strict-origin-when-cross-origin`, `origin` — у src (AC-49). Коробка та сама: 100% × 100%.
  const iframe = createEmbedIframe({
    videoId: opts.videoId,
    origin: opts.origin ?? window.location.origin,
    autoplay: opts.autoplay !== false,
  });
  if (mount.parentNode) mount.replaceWith(iframe);
  else mount.appendChild(iframe);

  // `videoId`/`playerVars`/`host` для готового iframe YouTube ігнорує (береться з src); лишені для підміни в тестах
  // і щоб опис плеєра не розходився з src.
  const player = new YT.Player(iframe, {
    width: '100%',
    height: '100%',
    host: PLAYER_HOST,
    ...(opts.videoId ? { videoId: opts.videoId } : {}),
    playerVars: {
      autoplay: opts.autoplay === false ? 0 : 1,
      mute: 1,
      playsinline: 1,
      rel: 0,
      origin: opts.origin ?? window.location.origin,
    },
    events: {
      onReady: () => {
        ready = true;
        if (pending && pending.id !== currentId) {
          currentId = pending.id;
          if (pending.mode === 'cue') cueAt(pending.id);
          else loadAt(pending.id);
        } else resync(false);
        pending = null;
        handlers.onReady?.();
      },
      onStateChange: (e) => {
        if (e.data === YTState.PLAYING) resync(false);
        handlers.onStateChange?.(e.data);
      },
      onError: (e) => handlers.onError?.(e.data),
      onAutoplayBlocked: () => handlers.onAutoplayBlocked?.(),
    },
  });

  const offResync = onRecordingResync(() => resync(true));

  const safe = (fn: () => void) => {
    if (destroyed || !ready) return;
    fn();
  };

  return {
    get videoId() {
      return currentId;
    },
    load(videoId) {
      if (destroyed) return;
      if (!ready) {
        pending = { id: videoId, mode: 'load' };
        return;
      }
      if (videoId === currentId) return;
      currentId = videoId;
      loadAt(videoId);
    },
    cue(videoId) {
      if (destroyed) return;
      if (!ready) {
        pending = { id: videoId, mode: 'cue' };
        return;
      }
      if (videoId === currentId) return;
      currentId = videoId;
      cueAt(videoId);
    },
    play: () => safe(() => player.playVideo()),
    pause: () => safe(() => player.pauseVideo()),
    mute: () => safe(() => player.mute()),
    unMute: () => safe(() => player.unMute()),
    isMuted: () => (ready && !destroyed ? player.isMuted() : true),
    isAudible: () => {
      if (!ready || destroyed) return false;
      try {
        if (player.isMuted()) return false;
        const vol = typeof player.getVolume === 'function' ? player.getVolume() : 100;
        return !(typeof vol === 'number' && vol <= 0);
      } catch {
        return false;
      }
    },
    getIframe: () => (ready && !destroyed ? player.getIframe() : null),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      offResync();
      player.destroy();
    },
  };
}

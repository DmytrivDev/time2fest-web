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
  getVideoData?(): { video_id?: string } | undefined;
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

/**
 * Запасний завантажувач — свіжа копія з нашого Worker-а (`workers/edge/src/ytLoader.ts`): Worker сам бере
 * youtube.com/iframe_api без даних відвідувача й віддає лише тіло, тож браузер на youtube.com/iframe_api не ходить і
 * cookies YouTube від завантажувача не отримує — для всіх, незалежно від згоди.
 */
export const LIVE_IFRAME_API_SRC = '/yt/iframe_api.live.js';
/**
 * Скільки чекати `onYouTubeIframeAPIReady` від кожного завантажувача. Наша копія має зашиту адресу
 * `www-widgetapi.js` з хешем версії: коли YouTube її прибере, копія завантажиться (onerror не буде), а внутрішній
 * скрипт — ні, і без цього таймера обіцянка висіла б вічно.
 */
export const IFRAME_API_TIMEOUT_MS = 8_000;
/**
 * Повільна мережа (2026-12-23): поки сам завантажувач або його `www-widgetapi.js` ще вантажаться (ні `load`, ні `error`),
 * таймер `IFRAME_API_TIMEOUT_MS` подовжується — на Fast 3G у черзі з шматками JS сторінки вони йдуть довше за 8 с, і
 * відмова (вона запам'ятовується до перезавантаження) лишала сторінку без відео. Але не довше за цю стелю від вставки.
 */
export const IFRAME_API_SLOW_CAP_MS = 45_000;

/** Скрипт ще вантажиться: вставлений, але ні `load`, ні `error` ще не було. */
const loading = new WeakSet<HTMLScriptElement>();
function track(script: HTMLScriptElement) {
  loading.add(script);
  const done = () => loading.delete(script);
  script.addEventListener('load', done, { once: true });
  script.addEventListener('error', done, { once: true });
}
/** `www-widgetapi.js`, який вставляє завантажувач, — щоб бачити, чи він ще в дорозі. */
function trackWidgetApi() {
  for (const el of document.querySelectorAll<HTMLScriptElement>('script[src*="www-widgetapi"]')) {
    if (!el.dataset.t2fTracked) {
      el.dataset.t2fTracked = '1';
      track(el);
    }
  }
}

let apiPromise: Promise<YTNamespace> | null = null;
/** Простір імен, яким обіцянка вже виконалась: пізня друга копія API (`window.YT` замінили) його не підмінить. */
let resolvedYT: YTNamespace | null = null;
/** Запасний завантажувач вставляємо щонайбільше раз на сторінку. */
let liveInjected = false;

/**
 * Завантажує `iframe_api` один раз на сторінку: спершу наша копія; якщо за `IFRAME_API_TIMEOUT_MS` API не готовий
 * або копія не завантажилась — один раз свіжа копія з Worker-а. Не вийшло й так — відмова; вона запам’ятовується до
 * перезавантаження сторінки, щоб наступні джерела ланцюжка не чекали знову по 16 с.
 * Рівно одне виконання: другий `onYouTubeIframeAPIReady` (пізно прокинулась перша копія) нічого не робить.
 */
export function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') return Promise.reject(new Error('YouTube IFrame API: лише в браузері'));
  if (resolvedYT) return Promise.resolve(resolvedYT);
  if (apiPromise) return apiPromise;
  if (window.YT?.Player) {
    resolvedYT = window.YT;
    return Promise.resolve(resolvedYT);
  }

  apiPromise = new Promise<YTNamespace>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stage: 'primary' | 'live' = 'primary';
    const finish = (err: Error | null) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      timer = null;
      if (err) return reject(err);
      resolvedYT = window.YT as YTNamespace;
      resolve(resolvedYT);
    };
    const inject = (src: string, onFail: () => void) => {
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onerror = onFail;
      track(script);
      // Завантажувач вставляє `www-widgetapi.js` під час виконання — одразу після `load` він уже в DOM.
      script.addEventListener('load', trackWidgetApi, { once: true });
      document.head.appendChild(script);
      const injectedAt = Date.now();
      const stillLoading = () => {
        trackWidgetApi();
        if (loading.has(script)) return true;
        return [...document.querySelectorAll<HTMLScriptElement>('script[src*="www-widgetapi"]')].some((el) => loading.has(el));
      };
      const arm = () => {
        timer = setTimeout(() => {
          if (settled) return;
          if (stillLoading() && Date.now() - injectedAt + IFRAME_API_TIMEOUT_MS <= IFRAME_API_SLOW_CAP_MS) arm();
          else onFail();
        }, IFRAME_API_TIMEOUT_MS);
      };
      if (timer) clearTimeout(timer);
      arm();
    };
    const fail = () => finish(new Error('YouTube IFrame API: не завантажився (копія й свіжа копія)'));
    const fallback = () => {
      if (settled || stage !== 'primary') return;
      stage = 'live';
      if (liveInjected) return fail();
      liveInjected = true;
      // Копія вже поставила `YT = { loading: 1 }` — свіжий завантажувач побачив би це й нічого не вантажив.
      // `var YT` з класичного скрипта не видаляється, тож лише обнуляємо.
      if (window.YT && !window.YT.Player) (window as { YT?: unknown }).YT = undefined;
      inject(LIVE_IFRAME_API_SRC, fail);
    };

    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (settled) return;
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
  /** Відео щойно замінили, і плеєр ще не підтвердив, що події вже про нове. */
  let unconfirmed = false;

  /** Запис — завантажити з позиції годинника; звичайне відео — як є. */
  const loadAt = (videoId: string) => {
    unconfirmed = true;
    const pos = recordingPosition(videoId);
    player.loadVideoById(pos ? { videoId, startSeconds: Math.floor(pos.seconds) } : videoId);
  };
  const cueAt = (videoId: string) => {
    unconfirmed = true;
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
        const old = stale();
        if (e.data === YTState.ENDED && old) return;
        handlers.onStateChange?.(e.data);
      },
      onError: (e) => {
        if (!stale()) handlers.onError?.(e.data);
      },
      onAutoplayBlocked: () => handlers.onAutoplayBlocked?.(),
    },
  });

  /**
   * Помилка чи кінець ПОПЕРЕДНЬОГО відео, що прийшли вже після вибору нового (2026-12-25: сервер замінив джерело, поки плеєр
   * вантажився, — помилка 150 старого викреслювала нове, справне, і ефір зникав). Відео, до якого належить подія, каже
   * сам плеєр (`getVideoData`). Одразу після заміни він мовчить, а черга ще віддає помилку старого: доки нове не підтверджене,
   * безіменна подія — теж про старе; відео не міняли — передаємо як є. Справжню помилку нового тут не згубити: сторож зависання.
   */
  const stale = (): boolean => {
    // Нове ще чекає готовності плеєра: усе, що прийшло дотепер, — про старе.
    if (pending && pending.id !== currentId) return true;
    const wanted = currentId;
    const actual = typeof player.getVideoData === 'function' ? player.getVideoData()?.video_id : undefined;
    if (!actual) return unconfirmed;
    if (actual === wanted) unconfirmed = false;
    return !!wanted && actual !== wanted;
  };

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

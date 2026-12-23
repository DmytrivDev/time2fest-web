// @vitest-environment jsdom
/**
 * Завантажувач YouTube IFrame API: наша копія `/yt/iframe_api.js`, а якщо вона не довела до
 * `onYouTubeIframeAPIReady` (зашита адреса www-widgetapi.js померла) або не завантажилась — один раз свіжа копія з
 * нашого Worker-а `/yt/iframe_api.live.js`. Браузер на youtube.com/iframe_api не ходить ніколи (рішення 2026-11-02).
 */
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

type Mod = typeof import('@/lib/player/youtubeApi');
let mod: Mod;

const scripts = (src: string) => [...document.head.querySelectorAll('script')].filter((s) => s.getAttribute('src') === src);
const allSrcs = () => [...document.head.querySelectorAll('script')].map((s) => s.getAttribute('src'));
const fireReady = (ns: object = { Player: class {} }) => {
  (window as unknown as { YT: unknown }).YT = ns;
  window.onYouTubeIframeAPIReady?.();
};
const failScript = (src: string) => scripts(src)[0]!.onerror?.(new Event('error'));
const track = <T,>(p: Promise<T>) => {
  const r: { state: 'pending' | 'resolved' | 'rejected'; value?: T; count: number } = { state: 'pending', count: 0 };
  p.then(
    (v) => {
      r.state = 'resolved';
      r.value = v;
      r.count++;
    },
    () => {
      r.state = 'rejected';
      r.count++;
    },
  );
  return r;
};

/**
 * Вставлені скрипти «завантажились» (подія `load` одразу після вставки), як у браузері на звичайній мережі. Тести
 * повільної мережі вимикають це (`autoLoad = false`): скрипт тоді «ще в дорозі».
 */
let autoLoad = true;
const loadScript = (src: string) => scripts(src)[0]!.dispatchEvent(new Event('load'));
let observer: MutationObserver | null = null;

beforeEach(async () => {
  vi.useFakeTimers();
  autoLoad = true;
  observer?.disconnect();
  observer = new MutationObserver((ms) => {
    if (!autoLoad) return;
    for (const m of ms) for (const n of m.addedNodes) if (n instanceof HTMLScriptElement) n.dispatchEvent(new Event('load'));
  });
  observer.observe(document.head, { childList: true });
  vi.resetModules();
  document.head.innerHTML = '';
  delete (window as { YT?: unknown }).YT;
  delete window.onYouTubeIframeAPIReady;
  mod = await import('@/lib/player/youtubeApi');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('loadYouTubeIframeApi', () => {
  it('повільна мережа: копія ще вантажиться — таймер подовжується, свіжої копії немає; догрузилась — готово', async () => {
    autoLoad = false;
    const r = track(mod.loadYouTubeIframeApi());
    await vi.advanceTimersByTimeAsync(mod.IFRAME_API_TIMEOUT_MS * 3);
    expect(scripts(mod.LIVE_IFRAME_API_SRC)).toHaveLength(0);
    expect(r.state).toBe('pending');
    loadScript(mod.IFRAME_API_SRC);
    fireReady();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.state).toBe('resolved');
    expect(scripts(mod.LIVE_IFRAME_API_SRC)).toHaveLength(0);
  });

  it('повільна мережа: www-widgetapi.js ще вантажиться — таймер подовжується', async () => {
    autoLoad = false;
    const r = track(mod.loadYouTubeIframeApi());
    // Копія завантажилась і вставила www-widgetapi.js, який ще в дорозі.
    const widget = document.createElement('script');
    widget.src = 'https://www.youtube.com/s/player/x/www-widgetapi.vflset/www-widgetapi.js';
    document.head.appendChild(widget);
    loadScript(mod.IFRAME_API_SRC);
    await vi.advanceTimersByTimeAsync(mod.IFRAME_API_TIMEOUT_MS * 2);
    expect(scripts(mod.LIVE_IFRAME_API_SRC)).toHaveLength(0);
    widget.dispatchEvent(new Event('load'));
    fireReady();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.state).toBe('resolved');
  });

  it('повільна мережа: не довше стелі — потім свіжа копія', async () => {
    autoLoad = false;
    track(mod.loadYouTubeIframeApi());
    await vi.advanceTimersByTimeAsync(mod.IFRAME_API_SLOW_CAP_MS - mod.IFRAME_API_TIMEOUT_MS);
    expect(scripts(mod.LIVE_IFRAME_API_SRC)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(mod.IFRAME_API_TIMEOUT_MS * 2);
    expect(scripts(mod.LIVE_IFRAME_API_SRC)).toHaveLength(1);
  });

  it('копія спрацювала — готово, запасний не потрібен', async () => {
    const r = track(mod.loadYouTubeIframeApi());
    expect(scripts(mod.IFRAME_API_SRC)).toHaveLength(1);
    fireReady();
    await vi.advanceTimersByTimeAsync(mod.IFRAME_API_TIMEOUT_MS * 3);
    expect(r.state).toBe('resolved');
    expect(scripts(mod.LIVE_IFRAME_API_SRC)).toHaveLength(0);
  });

  it('копія завантажилась, але ready не настав — за таймаутом свіжа копія, і вона доводить до кінця', async () => {
    // Копія встигла поставити YT = { loading: 1 } — свіжий завантажувач без скидання нічого б не вантажив.
    (window as unknown as { YT: unknown }).YT = { loading: 1, loaded: 0 };
    const r = track(mod.loadYouTubeIframeApi());
    await vi.advanceTimersByTimeAsync(mod.IFRAME_API_TIMEOUT_MS - 1);
    expect(scripts(mod.LIVE_IFRAME_API_SRC)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(scripts(mod.LIVE_IFRAME_API_SRC)).toHaveLength(1);
    expect(window.YT).toBeUndefined();
    fireReady();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.state).toBe('resolved');
  });

  it('копія не завантажилась (onerror) — одразу свіжа копія', async () => {
    const r = track(mod.loadYouTubeIframeApi());
    failScript(mod.IFRAME_API_SRC);
    expect(scripts(mod.LIVE_IFRAME_API_SRC)).toHaveLength(1);
    fireReady();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.state).toBe('resolved');
  });

  it('не вийшло й зі свіжою копією — відмова (за таймаутом)', async () => {
    const r = track(mod.loadYouTubeIframeApi());
    await vi.advanceTimersByTimeAsync(mod.IFRAME_API_TIMEOUT_MS);
    expect(r.state).toBe('pending');
    await vi.advanceTimersByTimeAsync(mod.IFRAME_API_TIMEOUT_MS);
    expect(r.state).toBe('rejected');
  });

  it('не вийшло й зі свіжою копією — відмова (обидві onerror, напр. Worker віддав 503)', async () => {
    const r = track(mod.loadYouTubeIframeApi());
    failScript(mod.IFRAME_API_SRC);
    failScript(mod.LIVE_IFRAME_API_SRC);
    await vi.advanceTimersByTimeAsync(0);
    expect(r.state).toBe('rejected');
  });

  it('свіжа копія вставляється щонайбільше раз, відмова запам’ятована', async () => {
    track(mod.loadYouTubeIframeApi());
    failScript(mod.IFRAME_API_SRC);
    failScript(mod.IFRAME_API_SRC); // повторний onerror тієї самої копії
    await vi.advanceTimersByTimeAsync(mod.IFRAME_API_TIMEOUT_MS * 3);
    const again = track(mod.loadYouTubeIframeApi());
    await vi.advanceTimersByTimeAsync(0);
    expect(again.state).toBe('rejected');
    expect(scripts(mod.LIVE_IFRAME_API_SRC)).toHaveLength(1);
    expect(scripts(mod.IFRAME_API_SRC)).toHaveLength(1);
  });

  it('браузер ніколи не вантажить youtube.com/iframe_api', async () => {
    track(mod.loadYouTubeIframeApi());
    failScript(mod.IFRAME_API_SRC);
    await vi.advanceTimersByTimeAsync(mod.IFRAME_API_TIMEOUT_MS * 3);
    expect(allSrcs().some((s) => s?.includes('youtube.com'))).toBe(false);
  });

  it('пізно прокинулась перша копія після запасної — одне виконання, один простір імен, один плеєр', async () => {
    (window as unknown as { YT: unknown }).YT = { loading: 1, loaded: 0 };
    const first = { Player: vi.fn() };
    const second = { Player: vi.fn() };
    const r = track(mod.loadYouTubeIframeApi());
    await vi.advanceTimersByTimeAsync(mod.IFRAME_API_TIMEOUT_MS);
    expect(scripts(mod.LIVE_IFRAME_API_SRC)).toHaveLength(1);
    fireReady(first); // пізня перша копія
    fireReady(second); // запасна теж догрузилась і підмінила window.YT
    await vi.advanceTimersByTimeAsync(mod.IFRAME_API_TIMEOUT_MS * 2);
    expect(r.state).toBe('resolved');
    expect(r.count).toBe(1);
    expect(r.value).toBe(first);
    // Наступні виклики (новий плеєр, вікна кімнати) — той самий простір імен, не підмінений.
    const again = track(mod.loadYouTubeIframeApi());
    await vi.advanceTimersByTimeAsync(0);
    expect(again.value).toBe(first);

    await mod.createYouTubePlayer(document.createElement('div'), { videoId: 'a' });
    expect(first.Player).toHaveBeenCalledTimes(1);
    expect(second.Player).not.toHaveBeenCalled();
  });
});

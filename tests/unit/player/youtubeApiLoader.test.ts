// @vitest-environment jsdom
/**
 * Завантажувач YouTube IFrame API: наша копія `/yt/iframe_api.js`, а якщо вона не довела до
 * `onYouTubeIframeAPIReady` (зашита адреса www-widgetapi.js померла) або не завантажилась — один раз оригінал з
 * youtube.com, і лише за згоди на cookies «Реклама» (рішення 2026-11-02).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const consent = { answered: true, necessary: true, analytics: false, marketing: true, facebookVideo: false };
vi.mock('@/stores/guest', () => ({ useGuestStore: { getState: () => ({ consent }) } }));

type Mod = typeof import('@/lib/player/youtubeApi');
let mod: Mod;

const scripts = (src: string) => [...document.head.querySelectorAll('script')].filter((s) => s.getAttribute('src') === src);
const fireReady = () => {
  (window as unknown as { YT: unknown }).YT = { Player: class {} };
  window.onYouTubeIframeAPIReady?.();
};
const track = (p: Promise<unknown>) => {
  const r: { state: 'pending' | 'resolved' | 'rejected' } = { state: 'pending' };
  p.then(
    () => (r.state = 'resolved'),
    () => (r.state = 'rejected'),
  );
  return r;
};

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  document.head.innerHTML = '';
  delete (window as { YT?: unknown }).YT;
  delete window.onYouTubeIframeAPIReady;
  consent.answered = true;
  consent.marketing = true;
  mod = await import('@/lib/player/youtubeApi');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('loadYouTubeIframeApi', () => {
  it('копія спрацювала — готово, оригінал не потрібен', async () => {
    const r = track(mod.loadYouTubeIframeApi());
    expect(scripts(mod.IFRAME_API_SRC)).toHaveLength(1);
    fireReady();
    await vi.advanceTimersByTimeAsync(mod.IFRAME_API_TIMEOUT_MS * 3);
    expect(r.state).toBe('resolved');
    expect(scripts(mod.OFFICIAL_IFRAME_API_SRC)).toHaveLength(0);
  });

  it('копія завантажилась, але ready не настав — за таймаутом оригінал, і він доводить до кінця', async () => {
    // Копія встигла поставити YT = { loading: 1 } — оригінал без скидання нічого б не вантажив.
    (window as unknown as { YT: unknown }).YT = { loading: 1, loaded: 0 };
    const r = track(mod.loadYouTubeIframeApi());
    await vi.advanceTimersByTimeAsync(mod.IFRAME_API_TIMEOUT_MS - 1);
    expect(scripts(mod.OFFICIAL_IFRAME_API_SRC)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(scripts(mod.OFFICIAL_IFRAME_API_SRC)).toHaveLength(1);
    expect(window.YT).toBeUndefined();
    fireReady();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.state).toBe('resolved');
  });

  it('копія не завантажилась (onerror) — одразу оригінал', async () => {
    const r = track(mod.loadYouTubeIframeApi());
    scripts(mod.IFRAME_API_SRC)[0]!.onerror?.(new Event('error'));
    expect(scripts(mod.OFFICIAL_IFRAME_API_SRC)).toHaveLength(1);
    fireReady();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.state).toBe('resolved');
  });

  it('не вийшло й з оригіналом — відмова (і за таймаутом, і за onerror)', async () => {
    const r = track(mod.loadYouTubeIframeApi());
    await vi.advanceTimersByTimeAsync(mod.IFRAME_API_TIMEOUT_MS);
    expect(r.state).toBe('pending');
    await vi.advanceTimersByTimeAsync(mod.IFRAME_API_TIMEOUT_MS);
    expect(r.state).toBe('rejected');

    vi.resetModules();
    document.head.innerHTML = '';
    mod = await import('@/lib/player/youtubeApi');
    const r2 = track(mod.loadYouTubeIframeApi());
    scripts(mod.IFRAME_API_SRC)[0]!.onerror?.(new Event('error'));
    scripts(mod.OFFICIAL_IFRAME_API_SRC)[0]!.onerror?.(new Event('error'));
    await vi.advanceTimersByTimeAsync(0);
    expect(r2.state).toBe('rejected');
  });

  it('оригінал вставляється щонайбільше раз, і відмова не запускає нового очікування', async () => {
    const p = mod.loadYouTubeIframeApi();
    track(p);
    scripts(mod.IFRAME_API_SRC)[0]!.onerror?.(new Event('error'));
    await vi.advanceTimersByTimeAsync(mod.IFRAME_API_TIMEOUT_MS * 3);
    const again = track(mod.loadYouTubeIframeApi());
    await vi.advanceTimersByTimeAsync(0);
    expect(again.state).toBe('rejected');
    expect(scripts(mod.OFFICIAL_IFRAME_API_SRC)).toHaveLength(1);
    expect(scripts(mod.IFRAME_API_SRC)).toHaveLength(1);
  });

  it('без згоди на «Рекламу» youtube.com не вантажимо — одразу відмова', async () => {
    consent.marketing = false;
    const r = track(mod.loadYouTubeIframeApi());
    scripts(mod.IFRAME_API_SRC)[0]!.onerror?.(new Event('error'));
    await vi.advanceTimersByTimeAsync(0);
    expect(r.state).toBe('rejected');
    expect(scripts(mod.OFFICIAL_IFRAME_API_SRC)).toHaveLength(0);
  });

  it('згоди ще не давали — теж без youtube.com', async () => {
    consent.answered = false;
    const r = track(mod.loadYouTubeIframeApi());
    await vi.advanceTimersByTimeAsync(mod.IFRAME_API_TIMEOUT_MS);
    expect(r.state).toBe('rejected');
    expect(scripts(mod.OFFICIAL_IFRAME_API_SRC)).toHaveLength(0);
  });
});

// Відкрита вкладка й стан сайту (lib/site/stateWatcher.ts): одне перезавантаження на зміну стану, випадкова затримка
// 0–120 с, відкладання під час оплати, входу, модального вікна, фокусу й незбереженого тексту; помилка — нічого.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STATE_JITTER_MS,
  STATE_POLL_MS,
  STATE_RELOAD_KEY,
  STATE_RETRY_MS,
  stateWatcherScript,
  type SiteState,
} from '@/lib/site/stateWatcher';

type Answer = { state: string } | 'error' | 'bad-json' | 503 | 404;

function setup(own: SiteState, opts: { path?: string; search?: string; random?: number } = {}) {
  let answer: Answer = { state: own };
  const reload = vi.fn();
  const fetch = vi.fn(async () => {
    if (answer === 'error') throw new TypeError('offline');
    if (answer === 503 || answer === 404) return new Response('{}', { status: answer });
    if (answer === 'bad-json') return new Response('not json', { status: 200 });
    return new Response(JSON.stringify(answer), { status: 200 });
  });
  const listeners: Record<string, ((e: { persisted?: boolean }) => void)[]> = {};
  const win = {
    document,
    sessionStorage,
    location: { pathname: opts.path ?? '/pass/', search: opts.search ?? '', reload },
    fetch,
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t),
    setInterval: (fn: () => void, ms: number) => setInterval(fn, ms),
    clearInterval: (t: ReturnType<typeof setInterval>) => clearInterval(t),
    Math: { random: () => opts.random ?? 0.5 },
    addEventListener: (type: string, fn: (e: { persisted?: boolean }) => void) => {
      (listeners[type] ??= []).push(fn);
    },
  };
  new Function('__w', stateWatcherScript(own, '__w'))(win);
  return {
    reload,
    fetch,
    win,
    set: (a: Answer) => {
      answer = a;
    },
    fire: (type: string, e: { persisted?: boolean } = {}) => listeners[type]?.forEach((f) => f(e)),
  };
}

/** Дочекатися промісів fetch → json → колбек. */
const flush = async () => {
  for (let round = 0; round < 4; round += 1) {
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    await vi.advanceTimersByTimeAsync(1);
  }
};
const poll = async () => {
  await vi.advanceTimersByTimeAsync(STATE_POLL_MS);
  await flush();
};

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '';
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('stateWatcherScript', () => {
  it('стан збігається — нічого не робить', async () => {
    const t = setup('prefest');
    await poll();
    expect(t.fetch).toHaveBeenCalledTimes(1);
    expect(t.reload).not.toHaveBeenCalled();
  });

  it('стан інший — одне перезавантаження після випадкової затримки, запобіжник у sessionStorage', async () => {
    const t = setup('prefest', { random: 0.5 });
    t.set({ state: 'festive' });
    await poll();
    expect(t.reload).not.toHaveBeenCalled();
    // Затримка 1 + 0.5 × 120 с; flush сам просуває годинник на кілька мс.
    await vi.advanceTimersByTimeAsync(STATE_JITTER_MS * 0.5 - 20);
    expect(t.reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(30);
    await flush();
    expect(t.reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(STATE_RELOAD_KEY)).toBe('festive');
  });

  it('затримка — у межах 0–120 с (Math.random → 0 і → майже 1)', async () => {
    const fast = setup('prefest', { random: 0 });
    fast.set({ state: 'festive' });
    await poll();
    await flush();
    expect(fast.reload).toHaveBeenCalledTimes(1);
    sessionStorage.clear();
    const slow = setup('prefest', { random: 0.9999 });
    slow.set({ state: 'festive' });
    await poll();
    await vi.advanceTimersByTimeAsync(STATE_JITTER_MS - 100);
    expect(slow.reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    await flush();
    expect(slow.reload).toHaveBeenCalledTimes(1);
  });

  it('запобіжник петлі: після перезавантаження до цього стану — більше ні', async () => {
    sessionStorage.setItem(STATE_RELOAD_KEY, 'festive');
    const t = setup('prefest', { random: 0 });
    t.set({ state: 'festive' });
    await poll();
    await poll();
    expect(t.reload).not.toHaveBeenCalled();
  });

  it('нова зміна стану (туди й назад) — знову одне перезавантаження', async () => {
    sessionStorage.setItem(STATE_RELOAD_KEY, 'festive');
    const t = setup('festive', { random: 0 });
    t.set({ state: 'prefest' });
    await poll();
    await flush();
    expect(t.reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(STATE_RELOAD_KEY)).toBe('prefest');
  });

  it('помилка мережі, 503, неправильний JSON, невідомий стан — нічого', async () => {
    const t = setup('prefest', { random: 0 });
    for (const a of ['error', 503, 'bad-json', { state: 'party' }] as Answer[]) {
      t.set(a);
      await poll();
      await vi.advanceTimersByTimeAsync(STATE_JITTER_MS);
      await flush();
    }
    expect(t.reload).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(STATE_RELOAD_KEY)).toBeNull();
  });

  it('404 (край без стану) — більше не питає', async () => {
    const t = setup('prefest', { random: 0 });
    t.set(404);
    await poll();
    t.set({ state: 'festive' });
    await poll();
    await poll();
    expect(t.fetch).toHaveBeenCalledTimes(1);
    expect(t.reload).not.toHaveBeenCalled();
  });

  it('стан повернувся до перезавантаження — скасовано', async () => {
    const t = setup('prefest', { random: 0.5 });
    t.set({ state: 'festive' });
    await poll();
    t.set({ state: 'prefest' });
    await vi.advanceTimersByTimeAsync(STATE_JITTER_MS);
    await flush();
    expect(t.reload).not.toHaveBeenCalled();
  });

  it('вкладка стала видимою — перевіряє одразу', async () => {
    const t = setup('prefest', { random: 0 });
    t.set({ state: 'festive' });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    await flush();
    expect(t.reload).toHaveBeenCalledTimes(1);
  });

  describe('відкладання', () => {
    const cases: [string, () => void, { path?: string; search?: string }?][] = [
      ['незбережений текст у полі (чат)', () => {
        document.body.innerHTML = '<textarea></textarea>';
        (document.querySelector('textarea') as HTMLTextAreaElement).value = 'Happy New Year!';
      }],
      ['фокус у полі введення', () => {
        document.body.innerHTML = '<input type="text" />';
        (document.querySelector('input') as HTMLInputElement).focus();
      }],
      ['текст у contenteditable', () => {
        document.body.innerHTML = '<div contenteditable="true">hi</div>';
      }],
      ['повернення з оплати (смуга)', () => {
        document.body.innerHTML = '<div data-return-notice="checking"></div>';
      }],
      ['відкрите модальне вікно (оплата, вхід)', () => {
        document.body.innerHTML = '<div role="dialog" aria-modal="true"></div>';
      }],
      ['адреса повернення з Creem', () => undefined, { search: '?order=abc' }],
      ['сторінка входу', () => undefined, { path: '/uk/login/' }],
    ];
    for (const [name, arrange, where] of cases) {
      it(`${name}: відкладає й перезавантажує, коли стає вільно`, async () => {
        arrange();
        const t = setup('prefest', { random: 0, ...where });
        t.set({ state: 'festive' });
        await poll();
        await vi.advanceTimersByTimeAsync(STATE_RETRY_MS * 3);
        await flush();
        expect(t.reload).not.toHaveBeenCalled();
        // Стало вільно: поле порожнє, фокус знято, смуги й вікна немає, адреса звичайна.
        (document.activeElement as HTMLElement | null)?.blur?.();
        document.body.innerHTML = '';
        t.win.location.pathname = '/pass/';
        t.win.location.search = '';
        await vi.advanceTimersByTimeAsync(STATE_RETRY_MS);
        await flush();
        expect(t.reload).toHaveBeenCalledTimes(1);
      });
    }
    it('чекбокси й приховані поля не вважаються незбереженим текстом', async () => {
      document.body.innerHTML = '<input type="checkbox" /><input type="hidden" value="x" />';
      (document.querySelector('input[type=checkbox]') as HTMLInputElement).checked = true;
      const t = setup('prefest', { random: 0 });
      t.set({ state: 'festive' });
      await poll();
      await flush();
      expect(t.reload).toHaveBeenCalledTimes(1);
    });
  });
});

// Відкрита вкладка після нового викладення (lib/site/chunkReload.ts): застарілий чанк → одне перезавантаження, без петлі.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHUNK_RELOAD_GAP_MS,
  CHUNK_RELOAD_KEY,
  chunkReloadScript,
  isChunkLoadError,
} from '@/lib/site/chunkReload';

type Handler = (e: Record<string, unknown>) => void;

function setup(storage: Pick<Storage, 'getItem' | 'setItem'> = sessionStorage) {
  const reload = vi.fn();
  const listeners: Record<string, Handler[]> = {};
  const win: Record<string, unknown> = {
    sessionStorage: storage,
    location: { reload },
    addEventListener: (type: string, fn: Handler) => {
      (listeners[type] ??= []).push(fn);
    },
  };
  new Function('__w', chunkReloadScript('__w'))(win);
  const fire = (type: string, e: Record<string, unknown>) => (listeners[type] ?? []).forEach((fn) => fn(e));
  return { reload, fire, win };
}

describe('chunk reload', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-31T10:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('a missing /_next/static script reloads once', () => {
    const { reload, fire } = setup();
    fire('error', { target: { tagName: 'SCRIPT', src: 'https://time2fest.com/_next/static/chunks/1ik6mlf8bzggi.js' } });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(CHUNK_RELOAD_KEY)).toBe(String(Date.now()));
  });

  it('no loop: the same error right after the reload does nothing; after the gap it may reload again', () => {
    const a = setup();
    a.fire('unhandledrejection', { reason: { name: 'ChunkLoadError', message: 'Loading chunk 123 failed.' } });
    expect(a.reload).toHaveBeenCalledTimes(1);
    // нова сторінка (той самий sessionStorage), файл бракує й далі
    vi.advanceTimersByTime(3_000);
    const b = setup();
    b.fire('unhandledrejection', { reason: { name: 'ChunkLoadError', message: 'Loading chunk 123 failed.' } });
    expect(b.reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(CHUNK_RELOAD_GAP_MS);
    b.fire('error', { message: 'Uncaught ChunkLoadError: Loading chunk 77 failed.' });
    expect(b.reload).toHaveBeenCalledTimes(1);
  });

  it('ignores other errors, other script hosts paths and images', () => {
    const { reload, fire } = setup();
    fire('error', { message: 'TypeError: x is undefined', error: new TypeError('x is undefined') });
    fire('error', { target: { tagName: 'SCRIPT', src: 'https://www.googletagmanager.com/gtag/js' } });
    fire('error', { target: { tagName: 'IMG', src: '/_next/static/media/a.png' } });
    fire('unhandledrejection', { reason: new Error('Failed to fetch') });
    expect(reload).not.toHaveBeenCalled();
  });

  it('dynamic import failures (Safari, Firefox, Chrome wording) count', () => {
    for (const message of [
      'Failed to fetch dynamically imported module: https://x/_next/static/chunks/a.js',
      'error loading dynamically imported module',
      'Importing a module script failed.',
      'Loading CSS chunk 9 failed',
    ]) {
      sessionStorage.clear();
      const { reload, fire } = setup();
      fire('unhandledrejection', { reason: new TypeError(message) });
      expect(reload, message).toHaveBeenCalledTimes(1);
    }
  });

  it('without usable sessionStorage it never reloads (cannot guarantee no loop)', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    const { reload, fire } = setup(broken);
    fire('unhandledrejection', { reason: { name: 'ChunkLoadError', message: 'Loading chunk 1 failed.' } });
    expect(reload).not.toHaveBeenCalled();
  });

  it('error boundaries use the same guard via window.__t2fChunkReload', () => {
    const { reload, win } = setup();
    const go = win.__t2fChunkReload as () => boolean;
    expect(go()).toBe(true);
    expect(go()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(isChunkLoadError({ name: 'ChunkLoadError', message: 'Loading chunk 5 failed.' })).toBe(true);
    expect(isChunkLoadError(new Error('boom'))).toBe(false);
  });
});

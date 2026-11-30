/**
 * SPEC-16 W51/W52/W54: відповіді сервера на скаргу й переклад (AC-33, AC-42), перечитування шляху автора (AC-49).
 * Нових станів сайту немає [А10]: подяка, смуга «Скаргу не надіслано», рядок «Не вдалося перекласти», вікно `TranslateGate`.
 */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuthorPanel } from '@/components/chat/parts/AuthorPanel';
import { sendReport } from '@/components/chat/hooks/useChatMessageActions';
import type { ChatService } from '@/lib/api/contracts/chat';
import { fail, ok, type ApiResult } from '@/lib/api/result';
import { getService, setServicesForTest } from '@/lib/api/services';
import { resetTranslations, setTranslateGateHandler, translate, translateResult, useTranslateMessage } from '@/lib/chat/translate';
import type { Author, ChatMessage } from '@/lib/data/types';
import { renderApp, stubBrowserApis } from '../us1/render';

let restore: (() => void) | undefined;
function withChat(over: Partial<ChatService>) {
  restore?.();
  restore = setServicesForTest({ chat: { ...getService('chat'), ...over } });
}
afterEach(() => {
  cleanup();
  restore?.();
  restore = undefined;
  resetTranslations();
  vi.useRealTimers();
});

const M: ChatMessage = {
  id: 'm1',
  room: 'world',
  kind: 'regular',
  createdAt: 1,
  author: { id: 'a1', nick: 'Tom', flagCode: 'GB', badges: [] },
  text: 'Happy New Year',
  moderation: 'ok',
};

describe('скарга: відповіді сервера (AC-33, EC-5)', () => {
  const run = async (res: ApiResult<void>) => {
    withChat({ report: async () => res });
    const set = vi.fn();
    await sendReport(M, set);
    return set;
  };
  it('ok, rate_limited, not_found — подяка лишається, смуги збою немає', async () => {
    expect(await run(ok(undefined))).not.toHaveBeenCalled();
    expect(await run(fail('rate_limited'))).not.toHaveBeenCalled();
    expect(await run(fail('not_found'))).not.toHaveBeenCalled();
  });
  it('unavailable і мережа — смуга «Скаргу не надіслано» з повтором', async () => {
    expect(await run(fail('unavailable'))).toHaveBeenCalledWith({ failed: M });
    expect(await run(fail('network'))).toHaveBeenCalledWith({ failed: M });
  });
});

describe('переклад: відповіді сервера (AC-42, EC-9)', () => {
  it('сервіс отримує лише messageId і мову', async () => {
    const spy = vi.fn(async () => ok('Щасливого Нового року'));
    withChat({ translate: spy });
    expect(await translate('m1', 'uk')).toBe('Щасливого Нового року');
    expect(spy).toHaveBeenCalledWith('m1', 'uk');
  });
  it('forbidden — окрема відмова (вікно пасу); translate-limit, unavailable, мережа — звичайна відмова', async () => {
    withChat({ translate: async () => fail('forbidden') });
    expect(await translateResult('m1', 'uk')).toEqual({ ok: false, reason: 'forbidden' });
    withChat({ translate: async () => fail('unavailable', { reason: 'translate-limit' }) });
    expect(await translateResult('m2', 'uk')).toEqual({ ok: false, reason: 'failed' });
    withChat({ translate: async () => fail('network') });
    expect(await translateResult('m3', 'uk')).toEqual({ ok: false, reason: 'failed' });
  });
  it('вдалий переклад кешується: другий запит без сервісу', async () => {
    const spy = vi.fn(async () => ok('Привіт'));
    withChat({ translate: spy });
    await translate('m4', 'uk');
    await translate('m4', 'uk');
    expect(spy).toHaveBeenCalledTimes(1);
  });
  it('forbidden у повідомленні: відкриваємо TranslateGate, лишаємо оригінал без рядка про збій', async () => {
    withChat({ translate: async () => fail('forbidden') });
    const gate = vi.fn();
    const off = setTranslateGateHandler(gate);
    const { result } = renderHook(() => useTranslateMessage(M, true));
    await waitFor(() => expect(gate).toHaveBeenCalledWith(M));
    await waitFor(() => expect(result.current.showing).toBe(false));
    expect(result.current.failed).toBe(false);
    off();
  });
  it('translate-limit: показуємо оригінал і рядок «Спробувати ще»', async () => {
    withChat({ translate: async () => fail('unavailable', { reason: 'translate-limit' }) });
    const gate = vi.fn();
    const off = setTranslateGateHandler(gate);
    const { result } = renderHook(() => useTranslateMessage(M, true));
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(gate).not.toHaveBeenCalled();
    off();
  });
});

describe('картка автора: скелет шляху й перечитування (AC-49)', () => {
  beforeAll(stubBrowserApis);
  const AUTHOR: Author = { id: 'u_karim', nick: 'Karim', flagCode: 'EG', badges: ['pass'] };
  it('поки шлях undefined — скелет; після відповіді — картка шляху', async () => {
    let answer: { points: never[]; hidden: boolean } | undefined = undefined;
    const readPath = vi.fn(() => answer);
    renderApp(<AuthorPanel author={AUTHOR} hasPass viewerHasPass readPath={readPath} />);
    expect(document.querySelector('[data-row="path-loading"]')).not.toBeNull();
    expect(document.querySelector('[data-row="path-card"]')).toBeNull();
    answer = { points: [], hidden: false };
    await waitFor(() => expect(document.querySelector('[data-row="path-card"]')).not.toBeNull(), { timeout: 2000 });
    expect(document.querySelector('[data-row="path-loading"]')).toBeNull();
    expect(readPath.mock.calls.length).toBeGreaterThan(1);
  });
  it('шлях приховано у відповіді — плашка «приховав», без скелета', () => {
    renderApp(<AuthorPanel author={AUTHOR} hasPass viewerHasPass readPath={() => ({ points: [], hidden: true })} />);
    expect(document.querySelector('[data-row="path-loading"]')).toBeNull();
    expect(document.querySelector('[data-row="route-hidden"]')).not.toBeNull();
  });
  it('через 10 с без відповіді скелет знімається (порожній шлях)', async () => {
    vi.useFakeTimers();
    renderApp(<AuthorPanel author={AUTHOR} hasPass viewerHasPass readPath={() => undefined} />);
    expect(document.querySelector('[data-row="path-loading"]')).not.toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_500);
    });
    expect(document.querySelector('[data-row="path-loading"]')).toBeNull();
    expect(document.querySelector('[data-row="path-card"]')).not.toBeNull();
  });
});

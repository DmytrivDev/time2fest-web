/**
 * Оплата тосту й пас у подарунок (рішення власника 2026-11-12; пас належить акаунту — 2026-11-10):
 * фільтр і підпис до оплати, свої тости переживають перезавантаження, незавершена оплата доходить до результату,
 * подарунковий пас гостя переходить на акаунт при першому вході чи створенні акаунта.
 */
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useChatFeed } from '@/lib/chat-sim/store';
import { PAY_ROUNDTRIP_MS } from '@/lib/offers/paySim';
import { useAuthStore } from '@/stores/auth';
import { useGuestStore } from '@/stores/guest';
import { useTestControls } from '@/stores/testControls';
import { setToastClock, TOAST_PAY_MS, useToastStore } from '@/stores/toast';
import { testHasPass } from '@/tests/unit/_support/pass';

const T0 = Date.UTC(2026, 11, 31, 22, 30, 0);
const hasPass = testHasPass;
const settle = () => act(() => vi.advanceTimersByTime(PAY_ROUNDTRIP_MS + TOAST_PAY_MS + 10));

function payToast(tier: 2 | 5 | 10, text = 'З Новим роком!') {
  const s = useToastStore.getState();
  s.prepare(tier, text);
  s.setText(text);
  return useToastStore.getState().pay();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  setToastClock(() => Date.now());
  window.localStorage.clear();
  useAuthStore.setState({ user: null, accounts: [], code: null, devicePass: null, sends: [], passes: {} });
  useGuestStore.getState().resetGuest();
  useGuestStore.setState({ nick: 'Олена', flagCode: 'UA' });
  useChatFeed.getState().reset();
  useToastStore.getState().reset();
  useToastStore.setState({ said: [] });
  useTestControls.getState().setPayResult('success');
});
afterEach(() => {
  useTestControls.getState().setPayResult('success');
  vi.useRealTimers();
});

describe('фільтр і підпис — до оплати', () => {
  it('текст із посиланням: оплату не починаємо, місце проблеми — у стані; змінили текст — проблему знято', () => {
    expect(payToast(5, 'Пишіть: t.me/olena_ny')).toBe(false);
    expect(useToastStore.getState()).toMatchObject({ phase: 'form', issue: { kind: 'link' } });
    useToastStore.getState().setText('Пишіть у чаті');
    expect(useToastStore.getState().issue).toBeNull();
    // Тостів цього сезону немає (SPEC-17): валідний текст оплату не починає — «Оплата не пройшла».
    expect(useToastStore.getState().pay()).toBe(false);
    expect(useToastStore.getState().phase).toBe('failed');
  });

  it('гість без дійсного ніку: оплату не починаємо (тост не підписують «Гість»)', () => {
    useGuestStore.setState({ nick: undefined });
    expect(payToast(5)).toBe(false);
    expect(useToastStore.getState().phase).toBe('form');
    useGuestStore.setState({ nick: 'О' });
    expect(payToast(5)).toBe(false);
  });

  it('тости вимкнено: pay не викликає checkout і не змінює пас', () => {
    expect(payToast(10)).toBe(false);
    expect(useToastStore.getState()).toMatchObject({ phase: 'failed', clientId: undefined });
    expect(hasPass()).toBe(false);
    settle();
    expect(useToastStore.getState().said).toEqual([]);
  });

  it('порожній текст — не оплачуємо', () => {
    useToastStore.getState().prepare(5, '');
    expect(useToastStore.getState().pay()).toBe(false);
  });
});

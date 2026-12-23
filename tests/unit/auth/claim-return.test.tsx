/** Вхід зі сторінки запрошення стрімера чи подарунка (власник 2026-12-23): новий акаунт повертається по пас, без кроку «Як тебе показувати». */
import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthPage } from '@/components/auth/AuthPage';
import { claimReturn, isClaimPath, rememberReturn } from '@/lib/auth/returnTo';
import { useAuthStore } from '@/stores/auth';
import { stubBrowserApis } from '../us1/render';
import { renderWithApp } from '../_support/render';

stubBrowserApis();
const { push, leave, router } = vi.hoisted(() => {
  const push = vi.fn();
  // Один і той самий об’єкт, як у Next: від нього залежить ефект старту сторінки входу.
  return { push, leave: vi.fn(), router: { push, replace: push, prefetch: vi.fn() } };
});
vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => router }));
vi.mock('@/lib/auth/leave', () => ({ leaveTo: leave }));

const settle = async () => {
  for (let i = 0; i < 6; i++) await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
};
const signUp = async () => {
  renderWithApp(<AuthPage mode="signin" />);
  await settle();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'fresh@example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Отримати код' }));
  await settle();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: useAuthStore.getState().code!.code } });
  await settle();
};

beforeEach(() => {
  window.sessionStorage.clear();
  push.mockClear();
  leave.mockClear();
  useAuthStore.setState({ user: null, accounts: [], code: null, devicePass: null, sends: [], passes: {} });
});

describe('повернення по пас', () => {
  it('адреси: запрошення й подарунок, з мовою і без; решта - ні', () => {
    for (const p of ['/uk/streamer/ABCD/', '/streamer/ABCD', '/gift/ABCD/', '/uk/gift/']) expect(isClaimPath(p)).toBe(true);
    for (const p of ['/uk/account/', '/pass/', '/streamers/', '/']) expect(isClaimPath(p)).toBe(false);
    rememberReturn('/uk/streamer/ABCD/?a=1');
    expect(claimReturn()).toBe('/uk/streamer/ABCD/?a=1&signin=email');
  });

  it.each(['/uk/streamer/STREAMER/', '/uk/gift/GIFTGIFT/'])('новий акаунт із %s - одразу назад', async (path) => {
    rememberReturn(path);
    await signUp();
    expect(leave).toHaveBeenCalledWith(`${path}?signin=email`);
    expect(screen.queryByText('Акаунт створено')).toBeNull();
  });

  it('з інших сторінок новий акаунт бачить крок профілю, як раніше', async () => {
    rememberReturn('/uk/rating/');
    await signUp();
    expect(leave).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(document.querySelector('[data-auth-title]')).not.toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Код із листа' })).toBeNull();
  });
});

/** SPEC-27: сторінка запрошення - стани, активація після входу, крок ніка, повтор після збою. */
import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StreamerInvite } from '@/components/streamers/StreamerInvite';
import { resetDirectoryForTest } from '@/lib/api/hooks/streamers';
import { fail, ok, type ApiResult } from '@/lib/api/result';
import { getService, setServicesForTest } from '@/lib/api/services';
import { grantSimStreamer, resetSimStreamers, simIsStreamer } from '@/lib/api/sim/streamers';
import { useAuthStore } from '@/stores/auth';
import { useGuestStore } from '@/stores/guest';
import { renderWithApp } from '../_support/render';

const push = vi.fn();
vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn() }) }));

const EMAIL = 'nova@example.com';
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
async function open(code: string) {
  window.history.replaceState(null, '', `/streamer/${code}`);
  renderWithApp(<StreamerInvite />);
  await settle();
}
const signIn = () => act(() => useAuthStore.getState().signInVerified(EMAIL, Date.now()));

beforeEach(() => {
  window.scrollTo = vi.fn() as typeof window.scrollTo;
  resetSimStreamers();
  resetDirectoryForTest();
  push.mockReset();
  useAuthStore.setState({ user: null, accounts: [], code: null, devicePass: null, sends: [], passes: {} });
  useGuestStore.setState({ nick: undefined });
});

describe('запрошення', () => {
  it('готове: привітання, подарунок, вхід тут; щойно ввійшли - пас активується сам', async () => {
    await open('streamer');
    expect(screen.getByText('Привіт, NovaPlays')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Пас для стрімера - твій' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Продовжити з Google' })).toBeInTheDocument();
    signIn();
    await settle();
    expect(screen.getByRole('heading', { name: 'Пас для стрімера твій!' })).toBeInTheDocument();
    expect(simIsStreamer(EMAIL)).toBe(true);
    expect(screen.getByRole('link', { name: 'Заповнити канал' })).toHaveAttribute('href', expect.stringMatching(/^\/account\/?#streamer$/));
  });

  it('прийшли вже з входом: пас чекає на кнопку й показує пошту', async () => {
    signIn();
    await open('STREAMER');
    expect(screen.getByText(EMAIL)).toBeInTheDocument();
    expect(simIsStreamer(EMAIL)).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Отримати пас' }));
    await settle();
    expect(simIsStreamer(EMAIL)).toBe(true);
  });

  it('нік зайнятий, свого немає - спершу крок ніка', async () => {
    const restore = setServicesForTest({ streamers: { ...getService('streamers'), inviteClaim: async () => ok({ status: 'activated', nickApplied: false }) } });
    signIn();
    await open('STREAMER');
    fireEvent.click(screen.getByRole('button', { name: 'Отримати пас' }));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Обрати нік' }));
    expect(push).toHaveBeenCalledWith('/signup/');
    restore();
  });

  it.each([
    ['USEDCASE', 'Запрошення вже використано'],
    ['REVXKEDX', 'Запрошення скасовано'],
    ['EXPREDXX', 'Час запрошення минув'],
    ['ABCD2345', 'Запрошення не знайдено'],
    ['', 'Запрошення не знайдено'],
  ])('код «%s» → %s', async (code, title) => {
    await open(code);
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
  });

  it('уже стрімер: запрошення лишається невикористаним', async () => {
    signIn();
    grantSimStreamer(EMAIL, 'purchase');
    await open('STREAMER');
    fireEvent.click(screen.getByRole('button', { name: 'Отримати пас' }));
    await settle();
    expect(screen.getByRole('heading', { name: 'У тебе вже є пас для стрімера' })).toBeInTheDocument();
  });

  it('своє використане запрошення - «уже твій»', async () => {
    signIn();
    await act(async () => void (await getService('streamers').inviteClaim('STREAMER')));
    await open('STREAMER');
    expect(screen.getByRole('heading', { name: 'Цей пас уже твій' })).toBeInTheDocument();
  });

  it('збій мережі: «Спробувати ще» відкриває запрошення', async () => {
    const real = getService('streamers');
    let first = true;
    const restore = setServicesForTest({
      streamers: { ...real, inviteLookup: (c): Promise<ApiResult<never>> | ReturnType<typeof real.inviteLookup> => (first ? ((first = false), Promise.resolve(fail('network'))) : real.inviteLookup(c)) },
    });
    await open('STREAMER');
    expect(screen.getByRole('heading', { name: 'Не вдалося відкрити запрошення' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Спробувати ще' }));
    await settle();
    expect(screen.getByText('Привіт, NovaPlays')).toBeInTheDocument();
    restore();
  });
});

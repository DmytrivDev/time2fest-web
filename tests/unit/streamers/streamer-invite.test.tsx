/** SPEC-27: сторінка запрошення - стани, активація після входу, напис кнопки до каналу, новий акаунт без сторінки реєстрації, повтор після збою. */
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PassShell } from '@/components/pass/PassShell';
import { StreamerInvite } from '@/components/streamers/StreamerInvite';
import { resetDirectoryForTest } from '@/lib/api/hooks/streamers';
import { takeWelcome } from '@/lib/auth/returnTo';
import { fail, ok, type ApiResult } from '@/lib/api/result';
import { getService, setServicesForTest } from '@/lib/api/services';
import { grantSimStreamer, resetSimStreamers, simIsStreamer } from '@/lib/api/sim/streamers';
import { useAuthStore } from '@/stores/auth';
import { useGuestStore } from '@/stores/guest';
import { renderWithApp } from '../_support/render';

const push = vi.fn();
vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => ({ push, replace: push, prefetch: vi.fn() }) }));
const ACTIVE = 'Твій пас для стрімера вже діє';
const toAccount = expect.stringMatching(/^\/account\/?#streamer$/);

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
    expect(screen.getByRole('heading', { name: ACTIVE })).toBeInTheDocument();
    expect(simIsStreamer(EMAIL)).toBe(true);
    expect(screen.getByRole('link', { name: 'Налаштувати інформацію про мій канал' })).toHaveAttribute('href', toAccount);
  }, 20_000);

  it('схвалена заявка: той самий сертифікат, інші слова; звичайне запрошення лишається подарунком', async () => {
    await open('APPRQVED');
    expect(screen.getByText('Заявку схвалено')).toBeInTheDocument();
    expect(document.body.textContent).toContain('Ми перевірили твій канал. Пас для тебе безплатний.');
    expect(document.body.textContent).not.toContain('Подарунок від');
    expect(screen.getByRole('heading', { level: 1, name: 'Пас для стрімера - твій' })).toBeInTheDocument();
    cleanup();
    await open('STREAMER');
    expect(document.body.textContent).toContain('Подарунок від Time2Fest для твого каналу');
    expect(screen.queryByText('Заявку схвалено')).toBeNull();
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

  it('новий акаунт Google (`new=1`): лишається тут і бачить «вже діє», а не сторінку реєстрації', async () => {
    act(() => void useAuthStore.getState().signInGoogle(Date.now()));
    window.history.replaceState(null, '', '/streamer/STREAMER?signin=google&new=1');
    renderWithApp(
      <PassShell passCurrent={false} profileStep="none" notice="streamer">
        <StreamerInvite />
      </PassShell>,
    );
    await settle();
    await settle();
    expect(screen.getByRole('heading', { name: ACTIVE })).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect(takeWelcome()).toBe(false);
    // Шапка: чинний пас стрімера - кнопки «Новорічний пас» немає.
    expect(within(screen.getByRole('banner')).queryByRole('link', { name: 'Новорічний пас' })).toBeNull();
  }, 20_000);

  it('новий акаунт кодом із пошти в цій картці - те саме вікно', async () => {
    await open('STREAMER');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: EMAIL } });
    fireEvent.click(screen.getByRole('button', { name: 'Отримати код' }));
    await settle();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: useAuthStore.getState().code!.code } });
    await settle();
    await settle();
    expect(screen.getByRole('heading', { name: ACTIVE })).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it.each([
    ['app/streamer/page.tsx'],
    ['app/gift/page.tsx'],
    ['app/pass/page.tsx'],
  ])('%s не веде новий акаунт на реєстрацію', (page) => {
    expect(readFileSync(page, 'utf8')).toContain('<PassFrame ');
    expect(readFileSync('components/site/PassFrame.tsx', 'utf8')).toContain('profileStep="none"');
  });

  it('посилання на канал уже є - «Мій канал»', async () => {
    const real = getService('streamers');
    const restore = setServicesForTest({
      streamers: {
        ...real,
        inviteClaim: async () => {
          grantSimStreamer(EMAIL, 'invite', { name: 'Nova', url: 'https://twitch.tv/nova', platform: 'twitch' });
          return ok({ status: 'activated', nickApplied: true });
        },
      },
    });
    signIn();
    await open('STREAMER');
    fireEvent.click(screen.getByRole('button', { name: 'Отримати пас' }));
    await settle();
    expect(screen.getByRole('link', { name: 'Мій канал' })).toHaveAttribute('href', toAccount);
    restore();
  });

  it('нік зайнятий, свого немає - кажемо про це, а обрати свій можна в профілі, не на сторінці реєстрації', async () => {
    const real = getService('streamers');
    const restore = setServicesForTest({
      streamers: {
        ...real,
        inviteClaim: async () => {
          grantSimStreamer(EMAIL, 'invite');
          return ok({ status: 'activated', nickApplied: false });
        },
      },
    });
    signIn();
    await open('STREAMER');
    fireEvent.click(screen.getByRole('button', { name: 'Отримати пас' }));
    await settle();
    expect(screen.getByText(/Нік «NovaPlays» уже зайнятий/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Налаштувати інформацію про мій канал' })).toHaveAttribute('href', toAccount);
    expect(push).not.toHaveBeenCalled();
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
    expect(screen.getByRole('heading', { name: ACTIVE })).toBeInTheDocument();
    expect(screen.getByText(/запрошення лишилось невикористаним/)).toBeInTheDocument();
  });

  it('своє використане запрошення - «вже діє»', async () => {
    signIn();
    await act(async () => void (await getService('streamers').inviteClaim('STREAMER')));
    await open('STREAMER');
    expect(screen.getByRole('heading', { name: ACTIVE })).toBeInTheDocument();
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

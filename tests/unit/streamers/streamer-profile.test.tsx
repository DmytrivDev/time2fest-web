/**
 * SPEC-27, власник 2026-12-23: у стрімера профіль і канал - одна форма «Профіль» (картинка, назва каналу = нік, посилання,
 * прапор) з однією кнопкою «Зберегти»; частковий збій каже правду. Чинний пас стрімера важить більше за давнє повернення.
 */
import { act, fireEvent, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useHeaderUser } from '@/components/auth/session';
import { AccountProfile } from '@/components/account/AccountProfile';
import { PassPlaque } from '@/components/account/PassPlaque';
import { PassRefundedPlaque } from '@/components/account/PassRefundedPlaque';
import { OverlayManager } from '@/components/shell/OverlayManager';
import { myStreamer, resetDirectoryForTest } from '@/lib/api/hooks/streamers';
import { fail } from '@/lib/api/result';
import { getService, setServicesForTest } from '@/lib/api/services';
import { grantSimStreamer, resetSimStreamers } from '@/lib/api/sim/streamers';
import { CoralProvider } from '@/lib/overlay/coral';
import { useAuthStore } from '@/stores/auth';
import { createDefaultGuest, useGuestStore } from '@/stores/guest';
import { stubBrowserApis } from '../us1/render';
import { renderWithApp } from '../_support/render';

stubBrowserApis();
vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }) }));
// jsdom не малює: справжній файл картинки вважаємо вже обрізаним.
vi.mock('@/lib/streamers/avatar', async (orig) => {
  const real = await orig<typeof import('@/lib/streamers/avatar')>();
  return { ...real, cropAvatar: async (f: Blob) => (f.type === 'image/png' ? { ok: true, image: f } : real.cropAvatar(f)) };
});
const refund = vi.hoisted(() => ({ on: false }));
vi.mock('@/lib/api/hooks/auth', async (orig) => {
  const real = await orig<typeof import('@/lib/api/hooks/auth')>();
  return {
    ...real,
    useSession: () => {
      const s = real.useSession();
      return refund.on && s.session ? { ...s, session: { ...s.session, passRefund: { status: 'refunded', refundedAt: 5 } } } : s;
    },
  };
});

const EMAIL = 'nova@example.com';
const settle = async () => {
  for (let i = 0; i < 6; i++) await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
};
const open = async (streamer: boolean) => {
  useAuthStore.getState().signInVerified(EMAIL, Date.now());
  if (streamer) grantSimStreamer(EMAIL, 'purchase');
  await act(async () => void (await myStreamer.refresh()));
  renderWithApp(
    <CoralProvider>
      <OverlayManager>
        <AccountProfile hasPass={false} />
      </OverlayManager>
    </CoralProvider>,
  );
  await settle();
};
const nick = () => screen.getByRole('textbox', { name: 'Назва каналу' });
const url = () => screen.getByRole('textbox', { name: 'Посилання на канал' });
const save = async () => {
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Зберегти' })));
  await settle();
};
const channel = async () => {
  const r = await getService('streamers').me();
  return r.ok ? r.value?.channel : undefined;
};
let restore = () => {};

beforeEach(() => {
  resetSimStreamers();
  resetDirectoryForTest();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/account/');
  useGuestStore.setState({ ...createDefaultGuest(), nick: undefined });
  useAuthStore.setState({ user: null, accounts: [], code: null, devicePass: null, sends: [], passes: {} });
  refund.on = false;
});
afterEach(() => {
  restore();
  restore = () => {};
});

describe('одна форма', () => {
  it('звичайна людина бачить профіль як раніше: нік і прапор', async () => {
    await open(false);
    expect(screen.getByRole('textbox', { name: 'Нік' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Посилання на канал' })).toBeNull();
    expect(document.querySelector('[data-block="streamer-picture"]')).toBeNull();
    expect(document.getElementById('streamer')).toBeNull();
  });

  it('стрімер: один заголовок «Профіль», одна «Зберегти», без вибору платформи; без картинки - прапор', async () => {
    await open(true);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Профіль');
    expect(screen.queryByText('Канал стрімера')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Зберегти' })).toHaveLength(1);
    expect(screen.queryByRole('radio')).toBeNull();
    expect(document.querySelector('[data-block="streamer-picture"]')).toHaveAttribute('data-shows', 'flag');
    expect(document.getElementById('streamer')).not.toBeNull();
    expect(screen.getByText('Пас для стрімера активний')).toBeInTheDocument();
    // Плашки «Оформити $7» у стрімера немає.
    expect(screen.queryByRole('link', { name: /Оформити/ })).toBeNull();
  });

  it('нік іде і в профіль, і назвою каналу; платформу каже посилання; порожнє посилання прибирає канал', async () => {
    await open(true);
    fireEvent.change(nick(), { target: { value: 'Nova Live' } });
    fireEvent.change(url(), { target: { value: 'nova' } });
    await save();
    expect(url()).toHaveAttribute('aria-invalid', 'true');
    expect(useGuestStore.getState().nick).toBeFalsy();
    fireEvent.change(url(), { target: { value: 'youtube.com/@nova' } });
    await save();
    expect(screen.getByText('Збережено')).toBeInTheDocument();
    expect(useGuestStore.getState().nick).toBe('Nova Live');
    expect(await channel()).toEqual({ name: 'Nova Live', url: 'https://youtube.com/@nova', platform: 'youtube' });
    fireEvent.change(url(), { target: { value: '' } });
    await save();
    expect(await channel()).toBeNull();
  });

  it('канал не записався: причина біля посилання, введене лишається, «Збережено» немає; повтор проходить', async () => {
    const real = getService('streamers');
    let broken = true;
    restore = setServicesForTest({ streamers: { ...real, update: async (p) => (broken ? fail('unavailable') : real.update(p)) } });
    await open(true);
    fireEvent.change(nick(), { target: { value: 'Nova' } });
    fireEvent.change(url(), { target: { value: 'twitch.tv/nova' } });
    await save();
    expect(screen.queryByText('Збережено')).toBeNull();
    expect(url()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/Посилання не збереглося/)).toBeInTheDocument();
    expect(nick()).toHaveValue('Nova');
    expect(url()).toHaveValue('twitch.tv/nova');
    broken = false;
    await save();
    expect(screen.getByText('Збережено')).toBeInTheDocument();
    expect(await channel()).toMatchObject({ name: 'Nova', url: 'https://twitch.tv/nova' });
  });

  it('нік зайнятий: причина біля назви, канал не чіпаємо', async () => {
    const update = vi.fn(getService('streamers').update);
    restore = setServicesForTest({ profile: { ...getService('profile'), update: async () => fail('conflict', { reason: 'taken' }) }, streamers: { ...getService('streamers'), update } });
    await open(true);
    fireEvent.change(nick(), { target: { value: 'Nova' } });
    fireEvent.change(url(), { target: { value: 'twitch.tv/nova' } });
    await save();
    expect(nick()).toHaveAttribute('aria-invalid', 'true');
    expect(url()).toHaveValue('twitch.tv/nova');
    expect(update).not.toHaveBeenCalled();
    expect(screen.queryByText('Збережено')).toBeNull();
  });

  it('пас забрали, поки сторінка відкрита, - чесне пояснення', async () => {
    restore = setServicesForTest({ streamers: { ...getService('streamers'), update: async () => fail('forbidden', { reason: 'not-streamer' }) } });
    await open(true);
    fireEvent.change(nick(), { target: { value: 'Nova' } });
    fireEvent.change(url(), { target: { value: 'twitch.tv/nova' } });
    await save();
    expect(screen.getByText(/Пас для стрімера на цьому акаунті вже не діє/)).toBeInTheDocument();
  });

  it('не картинка - причина біля картинки', async () => {
    await open(true);
    await act(async () => void fireEvent.change(document.querySelector('[data-row="streamer-file"]')!, { target: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] } }));
    expect(screen.getByText('Цей файл не вдалося відкрити як картинку. Спробуй JPG, PNG або WebP.')).toBeInTheDocument();
  });

  it('лише картинка: «Зберегти» засвічується, після запису вона в шапці й меню; прибрати - так само', async () => {
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:new');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    await open(true);
    fireEvent.change(nick(), { target: { value: 'Nova' } });
    await save();
    const button = () => screen.getByRole('button', { name: 'Зберегти' });
    const shows = () => document.querySelector('[data-block="streamer-picture"]')!.getAttribute('data-shows');
    const { result } = renderHook(() => useHeaderUser());
    expect(button()).toBeDisabled();
    await act(async () => void fireEvent.change(document.querySelector('[data-row="streamer-file"]')!, { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } }));
    expect(shows()).toBe('picture');
    expect(result.current?.picture).toBeNull();
    expect(button()).toBeEnabled();
    await save();
    await vi.waitFor(() => expect(result.current?.picture).toMatch(/^data:image/));
    expect(button()).toBeDisabled();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Прибрати' })));
    expect(shows()).toBe('flag');
    expect(button()).toBeEnabled();
    await save();
    expect(result.current?.picture).toBeNull();
    expect(button()).toBeDisabled();
    create.mockRestore();
    revoke.mockRestore();
  });

  it('перехід `#streamer` прокручує до форми', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    window.history.replaceState(null, '', '/account/#streamer');
    await open(true);
    expect(scroll).toHaveBeenCalled();
  });
});

describe('чинний пас стрімера й давнє повернення', () => {
  const plaques = async (streamer: boolean) => {
    refund.on = true;
    useAuthStore.getState().signInVerified(EMAIL, Date.now());
    // Сесія ще каже `hasPass: false`, а пас стрімера чинний.
    if (streamer) grantSimStreamer(EMAIL, 'invite');
    useAuthStore.setState({ passes: {}, devicePass: null });
    await act(async () => void (await myStreamer.refresh()));
    renderWithApp(
      <>
        <PassPlaque hasPass={false} />
        <PassRefundedPlaque />
      </>,
    );
    await settle();
  };
  it('стрімер повернення не бачить ніде', async () => {
    await plaques(true);
    expect(screen.queryByText('Оплату повернено, пас вимкнено')).toBeNull();
    expect(screen.queryByText('вимкнено')).toBeNull();
    expect(document.querySelector('[data-block="pass-plaque"]')).toHaveAttribute('data-pass', 'active');
  });
  it('без чинного паса - бачить', async () => {
    await plaques(false);
    expect(screen.getAllByText('Оплату повернено, пас вимкнено').length).toBe(2);
  });
});

/** SPEC-27: картка паса - третій варіант, ціна з довідника, рівень у старті оплати, успіх і «вже діє». */
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PassBuy } from '@/components/pass/PassBuy';
import { LEGAL_TEXT_VERSIONS } from '@/lib/api/contracts/checkout';
import { myStreamer, resetDirectoryForTest, streamerActions } from '@/lib/api/hooks/streamers';
import { fail } from '@/lib/api/result';
import { getService, setServicesForTest } from '@/lib/api/services';
import { grantSimStreamer, resetSimStreamers, setSimStreamerProduct, SIM_STREAMER_PRICE_VERSION } from '@/lib/api/sim/streamers';
import { useAuthStore } from '@/stores/auth';
import { usePassStore } from '@/stores/pass';
import { useTestControls } from '@/stores/testControls';
import { renderWithApp } from '../_support/render';

const EMAIL = 'nova@example.com';
const CONSENT = { age18: true as const, immediateSupply: true as const, textVersion: LEGAL_TEXT_VERSIONS.at(-1)! };
const card = () => renderWithApp(<PassBuy variant="page" onDone={vi.fn()} />);
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const option = () => screen.queryByRole('radio', { name: 'Для стрімера' });

beforeEach(() => {
  resetSimStreamers();
  resetDirectoryForTest();
  useAuthStore.setState({ user: null, accounts: [], code: null, devicePass: null, sends: [], passes: {} });
  usePassStore.getState().reset();
  useTestControls.getState().setPayResult('success');
});
afterEach(() => vi.restoreAllMocks());

const signIn = async () => {
  act(() => useAuthStore.getState().signInVerified(EMAIL, Date.now()));
  await act(async () => void (await myStreamer.refresh()));
};

describe('картка паса', () => {
  it('немає в продажу - два варіанти, як досі', async () => {
    setSimStreamerProduct(false);
    card();
    await settle();
    expect(screen.getByRole('radio', { name: 'Собі' })).toBeInTheDocument();
    expect(option()).toBeNull();
  });

  it('довідник не відповів - два варіанти, картка працює', async () => {
    const restore = setServicesForTest({ streamers: { ...getService('streamers'), directory: async () => fail('network') } });
    card();
    await settle();
    expect(option()).toBeNull();
    expect(screen.getByRole('button', { name: 'Продовжити з Google' })).toBeInTheDocument();
    restore();
  });

  it('вибір «Для стрімера»: ціна з довідника, перелік і рядок про трансляцію; назад - звичайний пас', async () => {
    await signIn();
    card();
    await settle();
    fireEvent.click(option()!);
    expect(screen.getByRole('heading', { name: 'Пас для стрімера на свій акаунт' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Оформити пас для стрімера - $19' })).toBeInTheDocument();
    // Замість «Як купити пас у подарунок» - «Що дає пас для стрімера» з переліком у вікні (власник 2026-12-23).
    expect(screen.queryByRole('button', { name: 'Як купити пас у подарунок' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Що дає пас для стрімера' }));
    const win = await screen.findByRole('dialog', { name: 'Що дає пас для стрімера' });
    expect(within(win).getAllByRole('listitem')).toHaveLength(4);
    expect(within(win).getByText(/не запускає й не перевіряє твою трансляцію/)).toBeInTheDocument();
    fireEvent.click(within(win).getByRole('button', { name: 'Зрозуміло' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(usePassStore.getState().priceVersion).toBe(SIM_STREAMER_PRICE_VERSION);
    fireEvent.click(screen.getByRole('radio', { name: 'Собі' }));
    expect(document.querySelector('[data-row="streamer-perks"]')).toBeNull();
    expect(screen.queryByText(/\$19/)).toBeNull();
  });

  it('зник із продажу, поки вибрано, - знову «Собі»', async () => {
    setSimStreamerProduct(false);
    usePassStore.getState().setMode('streamer');
    card();
    await settle();
    expect(usePassStore.getState().mode).toBe('self');
  });

  it('старт оплати несе рівень; звичайний пас - ні', async () => {
    await signIn();
    const start = vi.spyOn(getService('checkout'), 'start').mockResolvedValue(fail('network'));
    usePassStore.getState().setMode('streamer');
    usePassStore.getState().pay({ consent: CONSENT, priceVersion: 1 });
    await settle();
    expect(start.mock.calls[0]![0].product).toEqual({ kind: 'pass', tier: 'streamer' });
    act(() => {
      usePassStore.getState().reset();
      usePassStore.getState().pay({ consent: CONSENT, priceVersion: 1 });
    });
    await settle();
    expect(start.mock.calls[1]![0].product).toEqual({ kind: 'pass' });
  });

  it('власник Новорічного паса може оформити пас для стрімера', async () => {
    await signIn();
    act(() => useAuthStore.getState().grantPass(EMAIL, Date.now()));
    card();
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Оформити пас для стрімера' }));
    expect(screen.getByRole('button', { name: 'Оформити пас для стрімера - $19' })).toBeInTheDocument();
  });

  it('стрімер бачить «вже діє» і шлях до каналу, а не ще одну купівлю', async () => {
    useAuthStore.getState().signInVerified(EMAIL, Date.now());
    grantSimStreamer(EMAIL, 'purchase');
    act(() => useAuthStore.getState().grantPass(EMAIL, Date.now()));
    await act(async () => void (await myStreamer.refresh()));
    card();
    await settle();
    expect(screen.getByRole('heading', { name: 'Твій пас для стрімера вже діє' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Налаштувати інформацію про мій канал' })).toHaveAttribute('href', expect.stringMatching(/^\/account\/?#streamer$/));
    expect(screen.queryByRole('button', { name: 'Оформити пас для стрімера' })).toBeNull();
    // Посилання з’явилось - кнопка каже коротше (власник 2026-12-23).
    await act(async () => void (await streamerActions.update({ channel: { name: 'Nova', url: 'https://twitch.tv/nova', platform: 'twitch' } })));
    expect(screen.getByRole('link', { name: 'Мій канал' })).toHaveAttribute('href', expect.stringMatching(/^\/account\/?#streamer$/));
  });

  it('успіх веде до полів каналу', async () => {
    await signIn();
    usePassStore.setState({ phase: 'success', mode: 'streamer' });
    card();
    await settle();
    expect(screen.getByRole('heading', { name: 'Пас для стрімера активний!' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Налаштувати інформацію про мій канал' })).toHaveAttribute('href', expect.stringMatching(/^\/account\/?#streamer$/));
    // Дві дії (власник 2026-12-23): канал і пас у подарунок; «Повернутися на головну» тут немає.
    expect(screen.queryByRole('link', { name: 'Повернутися на головну' })).toBeNull();
  });

  it('після оплати «Купити пас у подарунок» відкриває форму лише з «Собі» і «У подарунок»', async () => {
    useAuthStore.getState().signInVerified(EMAIL, Date.now());
    grantSimStreamer(EMAIL, 'purchase');
    act(() => useAuthStore.getState().grantPass(EMAIL, Date.now()));
    await act(async () => void (await myStreamer.refresh()));
    usePassStore.setState({ phase: 'success', mode: 'streamer' });
    const { container } = card();
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Купити пас у подарунок' }));
    await settle();
    expect(usePassStore.getState()).toMatchObject({ phase: 'form', mode: 'gift' });
    expect(container.querySelector('[data-row="gift-choice"]')).toHaveAttribute('data-options', '2');
    expect(container.querySelector('[data-row="gift-fields"]')).not.toBeNull();
  });
});

/** SPEC-27: чат - картинка й галочка в стрімера, прапор без картинки, вкладка «Стрімери», картка з каналом; опитування й «я на сайті». */
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatPanel } from '@/components/chat/ChatPanel';
import { OverlayManager } from '@/components/shell/OverlayManager';
import { DIRECTORY_AFTER_BEAT_MS, DIRECTORY_POLL_MS, refreshDirectory, resetDirectoryForTest, startStreamerBeat, watchDirectory } from '@/lib/api/hooks/streamers';
import { getService, setServicesForTest } from '@/lib/api/services';
import { grantSimStreamer, resetSimStreamers } from '@/lib/api/sim/streamers';
import { useChatFeed } from '@/lib/chat-sim/store';
import type { Author, ChatMessage } from '@/lib/data/types';
import { CoralProvider } from '@/lib/overlay/coral';
import { useAuthStore } from '@/stores/auth';
import { useChatUi } from '@/stores/chat';
import { createDefaultGuest, useGuestStore } from '@/stores/guest';
import { renderApp, stubBrowserApis } from '../us1/render';

stubBrowserApis();
const PARTY = Date.parse('2027-01-01T00:20:00Z');
const AFTER = Date.parse('2027-01-02T00:00:00Z');
const msg = (id: string, author: Author): ChatMessage => ({ id, room: 'world', kind: 'regular', createdAt: PARTY - 60_000, author, text: `text ${id}`, moderation: 'ok' });
const KARIM: Author = { id: 'u_karim', nick: 'Karim', flagCode: 'EG', badges: ['pass'] };
const ANA: Author = { id: 'u_ana', nick: 'Ana Clara', flagCode: 'BR', badges: [] };
const TARAS: Author = { id: 'u_taras', nick: 'Тарас', flagCode: 'UA', badges: [] };

const setup = async (now = PARTY, ui = <ChatPanel />) => {
  renderApp(
    <CoralProvider>
      <OverlayManager>{ui}</OverlayManager>
    </CoralProvider>,
    now,
  );
  await act(async () => void (await refreshDirectory()));
};
const row = (id: string) => document.querySelector<HTMLElement>(`[data-msg-id="${id}"]`)!;

beforeEach(() => {
  resetSimStreamers();
  resetDirectoryForTest();
  window.sessionStorage.clear();
  useChatFeed.getState().reset();
  useChatUi.getState().reset();
  useGuestStore.setState(createDefaultGuest());
  useAuthStore.setState({ user: null, accounts: [], code: null, devicePass: null, sends: [], passes: {} });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('рядок чату', () => {
  it('акаунт проєкту: логотип замість прапора й плашка «Owner»; решта - без них', async () => {
    await setup();
    act(() => useChatFeed.getState().append([msg('o1', { id: 'u_own', nick: 'Time2Fest', flagCode: 'UA', badges: ['owner', 'pass'] }), msg('o2', TARAS)]));
    expect(row('o1').querySelector('img[src="/brand/owner-face-2.webp"]')).not.toBeNull();
    expect(row('o1').querySelector('[data-variant="owner"]')).toHaveTextContent('Owner');
    expect(row('o2').querySelector('[data-variant="owner"]')).toBeNull();
    expect(row('o2').querySelector('img[src="/brand/owner-face-2.webp"]')).toBeNull();
  });

  it('картинка й галочка в стрімера; без картинки - прапор; решта людей без змін', async () => {
    await setup();
    act(() => useChatFeed.getState().append([msg('m1', KARIM), msg('m2', ANA), msg('m3', TARAS)]));
    expect(row('m1').querySelector('[data-streamer-face] img[src^="data:image"]')).not.toBeNull();
    expect(within(row('m1')).getByRole('img', { name: 'Стрімер' })).toBeInTheDocument();
    expect(row('m2').querySelector('[data-streamer-face]')).toBeNull();
    expect(row('m2').querySelector('[data-flag="BR"]')).not.toBeNull();
    expect(within(row('m2')).getByRole('img', { name: 'Стрімер' })).toBeInTheDocument();
    expect(row('m3').querySelector('[data-streamer-tick]')).toBeNull();
    expect(row('m3').querySelector('[data-flag="UA"]')).not.toBeNull();
  });

  it('картинка не відкрилась - прапор на тому ж місці', async () => {
    await setup();
    act(() => useChatFeed.getState().append([msg('m1', KARIM)]));
    fireEvent.error(row('m1').querySelector('[data-streamer-face] > img')!);
    expect(row('m1').querySelector('[data-streamer-face]')).toBeNull();
    expect(row('m1').querySelector('[data-flag="EG"]')).not.toBeNull();
  });
});

describe('вкладка «Стрімери»', () => {
  const tab = () => screen.queryByRole('radio', { name: /^Стрімери/ });
  it('після останньої півночі вкладки немає', async () => {
    await setup(AFTER);
    expect(tab()).toBeNull();
  });
  it('на сторінці без кімнати країни: «Світ» і «Стрімери» з числом; список без тих, кого немає на сайті', async () => {
    await setup();
    expect(tab()).toHaveAccessibleName('Стрімери, зараз на сайті: 4');
    fireEvent.click(tab()!);
    const list = screen.getByRole('list', { name: 'Стрімери, які зараз на сайті' });
    expect(within(list).getAllByRole('button')).toHaveLength(4);
    expect(within(list).queryByText('Pierre')).toBeNull();
    expect(screen.getByText('Писати можна в кімнатах чату поруч')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Світ' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Світ' }));
    expect(screen.queryByText('Писати можна в кімнатах чату поруч')).toBeNull();
  });
  it('нікого - спокійний текст', async () => {
    const restore = setServicesForTest({ streamers: { ...getService('streamers'), directory: async () => ({ ok: true, value: { at: 1, streamers: [] } }) } });
    await setup();
    fireEvent.click(tab()!);
    expect(screen.getByRole('heading', { name: 'Зараз тут тихо' })).toBeInTheDocument();
    restore();
  });
  it('акаунт проєкту стоїть з логотипом, хоч яку картинку завантажив; стрімер - зі своєю', async () => {
    const mine = '/api/streamers/avatar/aaaaaaaaaaaaaaaaaaaa';
    const people = [
      { authorId: 'own', nick: 'Time2Fest', flagCode: 'UA', avatar: mine, owner: true as const, online: true },
      { authorId: 'str', nick: 'Streamer', flagCode: 'US', avatar: '/api/streamers/avatar/bbbbbbbbbbbbbbbbbbbb', online: true },
    ];
    const restore = setServicesForTest({ streamers: { ...getService('streamers'), directory: async () => ({ ok: true, value: { at: 1, streamers: people } }) } });
    await setup();
    fireEvent.click(tab()!);
    const face = (id: string) => document.querySelector(`[data-streamer="${id}"] [data-streamer-face] img[src^="/"]:not([src*="flags"])`)?.getAttribute('src');
    expect(face('own')).toBe('/brand/owner-face-2.webp');
    expect(face('str')).toBe('/api/streamers/avatar/bbbbbbbbbbbbbbbbbbbb');
    fireEvent.click(document.querySelector('[data-streamer="own"]')!);
    expect(screen.getByRole('dialog').querySelector('[data-variant="owner"]')).toHaveTextContent('Owner');
    restore();
  });
  it('рядок відкриває картку: канал у новій вкладці без довіри до посилання', async () => {
    await setup();
    fireEvent.click(tab()!);
    fireEvent.click(document.querySelector('[data-streamer="u_karim"]')!);
    const link = await screen.findByRole('link', { name: /Перейти на канал Karim/ });
    expect(link).toHaveAttribute('href', 'https://www.twitch.tv/karimlive');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow ugc');
    expect(document.querySelector('[data-badge="pass"]')).toHaveTextContent('Пас для стрімера');
  });
});

describe('опитування довідника', () => {
  it('одне на вкладку, лише поки чат видно; збій лишає дані', async () => {
    vi.useFakeTimers();
    const directory = vi.spyOn(getService('streamers'), 'directory');
    const a = watchDirectory();
    const b = watchDirectory();
    await vi.advanceTimersByTimeAsync(0);
    expect(directory).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(DIRECTORY_POLL_MS * 1.1 + 10);
    expect(directory).toHaveBeenCalledTimes(2);
    a();
    b();
    await vi.advanceTimersByTimeAsync(DIRECTORY_POLL_MS * 5);
    expect(directory).toHaveBeenCalledTimes(2);
  });
});

describe('«я на сайті»', () => {
  it('стрімер - щохвилини; не стрімер - один запит і тиша', async () => {
    vi.useFakeTimers();
    useAuthStore.getState().signInVerified('nova@example.com', Date.now());
    const beat = vi.spyOn(getService('streamers'), 'beat');
    const stop = startStreamerBeat('u1');
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(beat).toHaveBeenCalledTimes(1);
    stop();
    window.sessionStorage.clear();
    grantSimStreamer('nova@example.com', 'purchase');
    const stop2 = startStreamerBeat('u1');
    await vi.advanceTimersByTimeAsync(3 * 60_000 + 10);
    expect(beat).toHaveBeenCalledTimes(1 + 4);
    stop2();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(beat).toHaveBeenCalledTimes(1 + 4);
  });

  it('після першого «я на сайті» відкритий чат перечитує список раз, не чекаючи хвилини', async () => {
    vi.useFakeTimers();
    useAuthStore.getState().signInVerified('nova@example.com', Date.now());
    grantSimStreamer('nova@example.com', 'purchase');
    const directory = vi.spyOn(getService('streamers'), 'directory');
    const unwatch = watchDirectory();
    const stop = startStreamerBeat('u1');
    await vi.advanceTimersByTimeAsync(10);
    const before = directory.mock.calls.length;
    await vi.advanceTimersByTimeAsync(DIRECTORY_AFTER_BEAT_MS + 10);
    expect(directory).toHaveBeenCalledTimes(before + 1);
    stop();
    unwatch();
  });
});

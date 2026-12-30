'use client';

/**
 * Хуки домену «Стрімери» (SPEC-27) - єдине, що бачать компоненти.
 * - Довідник: один на вкладку. Опитується раз на 60 с (з розкидом) лише поки чат видно й вкладка відкрита
 *   (`usePollStreamers`); картка паса читає його раз заради ціни (`useStreamerProduct`). Збій лишає останні дані.
 * - Свій запис стрімера (`useMyStreamer`) - кабінет, картка паса, запрошення.
 * - «Я на сайті» (`useStreamerBeat`): поки стрімер тримає відкритою будь-яку сторінку.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import {
  STREAMER_BEAT_MS,
  type MyStreamer,
  type MyStreamerPatch,
  type StreamerDirectory,
  type StreamerPublic,
  type StreamersService,
} from '../contracts/streamers';
import type { ApiResult } from '../result';
import { createResource, useResource, type ResourceState } from '../resource';
import { getService } from '../services';
import { currentSession, useSession } from './auth';

// ── Довідник ────────────────────────────────────────────────────────────────

/** Раз на стільки перечитуємо довідник, поки видно чат. */
export const DIRECTORY_POLL_MS = 60_000;
/** Розкид ±10 %, щоб вкладки не ходили на сервер одночасно. */
export const DIRECTORY_JITTER = 0.1;
/** Скільки чекати після власного «я на сайті», щоб довідник уже був без старої копії на краю (`s-maxage=15`). */
export const DIRECTORY_AFTER_BEAT_MS = 16_000;

export interface StreamerDirectoryView {
  byId: ReadonlyMap<string, StreamerPublic>;
  /** Хто зараз на сайті. */
  online: readonly StreamerPublic[];
  ready: boolean;
  /** Остання спроба не вдалася (дані, якщо були, лишаються). */
  failed: boolean;
}
interface DirectoryState {
  data: StreamerDirectory | undefined;
  /** Те саме, готове для показу: рахуємо раз на відповідь, а не в кожному рядку чату. */
  view: StreamerDirectoryView;
}
const EMPTY: DirectoryState = { data: undefined, view: { byId: new Map(), online: [], ready: false, failed: false } };
const useDirectoryStore = create<DirectoryState>()(() => EMPTY);

const stateOf = (data: StreamerDirectory): DirectoryState => ({
  data,
  view: { byId: new Map(data.streamers.map((s) => [s.authorId, s])), online: data.streamers.filter((s) => s.online), ready: true, failed: false },
});

let inFlight: Promise<void> | null = null;
let readAt = 0;
let watchers = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Перечитати довідник; одночасні виклики чекають на той самий запит. */
export function refreshDirectory(): Promise<void> {
  inFlight ??= getService('streamers')
    .directory()
    .then((res) => useDirectoryStore.setState((st) => (res.ok ? stateOf(res.value) : { view: { ...st.view, failed: true } })))
    .finally(() => {
      inFlight = null;
      readAt = Date.now();
    });
  return inFlight;
}

const pageVisible = () => document.visibilityState !== 'hidden';

function plan(): void {
  clearTimeout(timer);
  timer = undefined;
  if (watchers === 0 || !pageVisible()) return;
  const period = DIRECTORY_POLL_MS * (1 - DIRECTORY_JITTER + Math.random() * 2 * DIRECTORY_JITTER);
  timer = setTimeout(() => void refreshDirectory().then(plan), readAt === 0 ? 0 : Math.max(0, readAt + period - Date.now()));
}

/** Чат видно: опитування йде, поки не викликано повернену функцію (лічильник - на кілька чатів одне опитування). */
export function watchDirectory(): () => void {
  watchers += 1;
  if (watchers === 1) {
    document.addEventListener('visibilitychange', plan);
    plan();
  }
  let open = true;
  return () => {
    if (!open) return;
    open = false;
    watchers -= 1;
    if (watchers > 0) return;
    document.removeEventListener('visibilitychange', plan);
    plan();
  };
}

/** Опитувати довідник, поки `visible`. */
export function usePollStreamers(visible: boolean): void {
  useEffect(() => (visible ? watchDirectory() : undefined), [visible]);
}

export const useStreamerDirectory = (): StreamerDirectoryView => useDirectoryStore((st) => st.view);

/** Стрімер за id автора повідомлення; звичайна людина - `undefined`. */
export const useStreamer = (authorId: string | undefined): StreamerPublic | undefined =>
  useDirectoryStore((st) => (authorId === undefined ? undefined : st.view.byId.get(authorId)));

export type StreamerProduct = NonNullable<StreamerDirectory['product']>;

export interface StreamerProductView {
  product: StreamerProduct | undefined;
  /** Довідник ще читаємо вперше. */
  loading: boolean;
}

/** Пас для стрімера в продажу (ціна й її версія) - одне читання довідника на картку паса. */
export function useStreamerProduct(): StreamerProductView {
  const data = useDirectoryStore((st) => st.data);
  const failed = useDirectoryStore((st) => st.view.failed);
  useEffect(() => {
    if (Date.now() - readAt > DIRECTORY_POLL_MS || !useDirectoryStore.getState().data) void refreshDirectory();
  }, []);
  return { product: data?.product, loading: data === undefined && !failed };
}

/** Ціна паса для стрімера поза React (старт оплати). */
export const currentStreamerProduct = (): StreamerProduct | undefined => useDirectoryStore.getState().data?.product;

/** Тести: забути довідник і опитування. */
export function resetDirectoryForTest(): void {
  clearTimeout(timer);
  timer = undefined;
  watchers = 0;
  readAt = 0;
  inFlight = null;
  document.removeEventListener('visibilitychange', plan);
  useDirectoryStore.setState(EMPTY);
}

// ── Свій запис ──────────────────────────────────────────────────────────────

/** Запис разом з акаунтом, для якого його прочитано: після входу в інший акаунт чужий запис не показуємо. */
interface Mine {
  userId: string | null;
  streamer: MyStreamer | null;
}

/** Акаунт, про який уже відомо, що він стрімер (свій запис або прийняте «я на сайті»). */
const useKnownStreamer = create<{ userId: string | null }>(() => ({ userId: null }));
function noteStreamer(userId: string, streamer: boolean): void {
  const known = useKnownStreamer.getState().userId;
  if (streamer ? known !== userId : known === userId) useKnownStreamer.setState({ userId: streamer ? userId : null });
}

/**
 * Чи має той, хто увійшов, чинний пас для стрімера - без власного запиту: шапка є на кожній сторінці, а «я на сайті» і так іде
 * з кожної. Пас стрімера важить більше за сесію, яка про нього ще не знає.
 */
export function useIsStreamer(): boolean {
  const userId = useSession().session?.user?.id ?? null;
  const known = useKnownStreamer((st) => st.userId);
  return userId !== null && known === userId;
}

export const myStreamer = createResource<Mine>(() => ({
  load: async () => {
    const userId = currentSession()?.user?.id ?? null;
    if (userId === null) return { ok: true, value: { userId, streamer: null } };
    const res = await getService('streamers').me();
    if (res.ok) noteStreamer(userId, res.value !== null);
    return res.ok ? { ok: true, value: { userId, streamer: res.value } } : res;
  },
}));

export interface MyStreamerView {
  /** `false` - ще невідомо (сесія чи запис у дорозі). */
  ready: boolean;
  /** Прочитати не вдалося: чи людина стрімер - невідомо. */
  failed: boolean;
  streamer: MyStreamer | null;
}

export function useMyStreamer(): MyStreamerView {
  const { ready, session } = useSession();
  const userId = session?.user?.id ?? null;
  const st = useResource(myStreamer);
  const stale = ready && st.status !== 'loading' && st.data !== undefined && st.data.userId !== userId;
  useEffect(() => {
    if (stale) void myStreamer.refresh();
  }, [stale]);
  if (!ready) return { ready: false, failed: false, streamer: null };
  if (userId === null) return { ready: true, failed: false, streamer: null };
  if (st.data?.userId === userId) return { ready: true, failed: false, streamer: st.data.streamer };
  return { ready: st.status === 'error', failed: st.status === 'error', streamer: null };
}

const never = () => () => undefined;
const NO_MINE: ResourceState<Mine> = { status: 'idle', data: undefined, error: null };

/**
 * Картинка того, хто увійшов, для аватара в шапці, меню й кабінеті. Шапка є на кожній сторінці, тож свій запис читаємо лише
 * тоді, коли вже відомо, що це стрімер; решта людей зайвого запиту не робить.
 */
export function useStreamerPicture(): string | null {
  const streamer = useIsStreamer();
  const userId = useSession().session?.user?.id ?? null;
  const st = useSyncExternalStore(streamer ? myStreamer.subscribe : never, myStreamer.getSnapshot, () => NO_MINE);
  const stale = streamer && st.status !== 'loading' && st.data !== undefined && st.data.userId !== userId;
  useEffect(() => {
    if (stale) void myStreamer.refresh();
  }, [stale]);
  return streamer && st.data?.userId === userId ? (st.data.streamer?.avatar ?? null) : null;
}

/** Акаунт щойно став стрімером (оплата, запрошення): свій запис, довідник і «я на сайті» - наново. */
export function streamerActivated(): Promise<void> {
  void refreshDirectory();
  forgetNotStreamer();
  return myStreamer.refresh();
}

function keep(res: ApiResult<MyStreamer>): ApiResult<MyStreamer> {
  if (res.ok) {
    myStreamer.mutate((m) => ({ ...m, streamer: res.value }));
    void refreshDirectory();
    // Край ще віддає стару копію списку: перечитати, коли вона мине, щоб своя картинка з'явилась у чаті без очікування.
    setTimeout(() => void refreshDirectory(), DIRECTORY_AFTER_BEAT_MS);
  }
  return res;
}

export const streamerActions = {
  update: (patch: MyStreamerPatch) => getService('streamers').update(patch).then(keep),
  putAvatar: (image: Blob) => getService('streamers').putAvatar(image).then(keep),
  removeAvatar: () => getService('streamers').removeAvatar().then(keep),
  inviteLookup: (code: string) => getService('streamers').inviteLookup(code),
  inviteClaim: (code: string) => getService('streamers').inviteClaim(code),
  apply: (input: Parameters<StreamersService['apply']>[0]) => getService('streamers').apply(input),
} as const;

// ── «Я на сайті» ────────────────────────────────────────────────────────────

/** Відповідь «не стрімер» памʼятаємо на вкладку стільки, щоб звичайні гості не питали сервер на кожній сторінці. */
export const NOT_STREAMER_MEMO_MS = 10 * 60_000;
const MEMO_KEY = 't2f:not-streamer';
const beatWakers = new Set<() => void>();

function forgetNotStreamer(): void {
  try {
    window.sessionStorage.removeItem(MEMO_KEY);
  } catch {
    /* сховища немає */
  }
  beatWakers.forEach((wake) => wake());
}
function rememberNotStreamer(userId: string): void {
  try {
    window.sessionStorage.setItem(MEMO_KEY, JSON.stringify({ userId, at: Date.now() }));
  } catch {
    /* сховища немає - спитаємо на наступній сторінці */
  }
}
function knownNotStreamer(userId: string): boolean {
  try {
    const m = JSON.parse(window.sessionStorage.getItem(MEMO_KEY) ?? 'null') as { userId?: string; at?: number } | null;
    return m?.userId === userId && typeof m.at === 'number' && Date.now() - m.at < NOT_STREAMER_MEMO_MS;
  } catch {
    return false;
  }
}

/** Слати «я на сайті», поки сторінка відкрита й видима; `not-streamer` чи вихід з акаунта - зупинитись. Повертає зупинку. */
export function startStreamerBeat(userId: string): () => void {
  let next: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let sending = false;
  let sentAt = 0;
  let first = true;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let pause = STREAMER_BEAT_MS;

  const schedule = (ms: number) => {
    clearTimeout(next);
    if (!stopped && pageVisible()) next = setTimeout(() => void send(), ms);
  };
  const send = async () => {
    if (stopped || sending || !pageVisible() || knownNotStreamer(userId)) return;
    sending = true;
    sentAt = Date.now();
    const res = await getService('streamers').beat();
    sending = false;
    if (stopped) return;
    if (res.ok) {
      noteStreamer(userId, true);
      pause = Math.max(res.value.nextBeatMs, STREAMER_BEAT_MS / 2);
      // Стрімер має побачити себе у вкладці «Стрімери» без хвилини порожнього списку.
      if (first) refreshTimer = setTimeout(() => void (watchers > 0 && refreshDirectory()), DIRECTORY_AFTER_BEAT_MS);
      first = false;
    } else if (res.error.code === 'forbidden' || res.error.code === 'unauthorized') {
      rememberNotStreamer(userId);
      noteStreamer(userId, false);
      return;
    }
    schedule(pause);
  };
  const onVisible = () => {
    clearTimeout(next);
    if (pageVisible()) schedule(sentAt === 0 ? 0 : Math.max(0, sentAt + pause - Date.now()));
  };
  const wake = () => schedule(0);

  document.addEventListener('visibilitychange', onVisible);
  beatWakers.add(wake);
  schedule(0);
  return () => {
    stopped = true;
    clearTimeout(next);
    clearTimeout(refreshTimer);
    document.removeEventListener('visibilitychange', onVisible);
    beatWakers.delete(wake);
  };
}

export function useStreamerBeat(): void {
  const userId = useSession().session?.user?.id ?? null;
  useEffect(() => (userId === null ? undefined : startStreamerBeat(userId)), [userId]);
}

// ── Видимість чату ──────────────────────────────────────────────────────────

function createScreenStore() {
  let visible = typeof window !== 'undefined' && typeof window.IntersectionObserver === 'undefined';
  let observer: IntersectionObserver | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => visible,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    observe: (el: Element | null) => {
      observer?.disconnect();
      observer = null;
      if (typeof window.IntersectionObserver === 'undefined') return;
      const set = (v: boolean) => {
        visible = v;
        listeners.forEach((l) => l());
      };
      if (!el) return set(false);
      observer = new IntersectionObserver((entries) => set(entries.at(-1)?.isIntersecting ?? false));
      observer.observe(el);
    },
  };
}

/** Чи видно елемент на екрані (згорнутий чи схований чат - ні). Без `IntersectionObserver` вважаємо, що видно. */
export function useOnScreen(): { ref: (el: Element | null) => void; visible: boolean } {
  const [store] = useState(createScreenStore);
  const visible = useSyncExternalStore(store.subscribe, store.get, () => false);
  return { ref: store.observe, visible };
}

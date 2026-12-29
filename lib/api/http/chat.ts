/**
 * Адаптер `http` домену `chat` (SPEC-15, AC-20, AC-43, AC-44, AC-56, [А18]). Рецепт — `docs/backend/frontend-seam.md` §6.0
 * (як `passport.ts`): `credentials: 'include'`, відповіді перевіряють безzod-охоронці `@time2fest/contracts` (`chatGuard`).
 * - `history` — `GET /api/chat/rooms/:room/history?limit=`; відповідь дає `channel` (точне ім’я каналу, AC-56) і
 *   `viewerAuthorId` (за ним позначаємо «своє»). Свої реакції тримаємо тут: широкомовні події їх не несуть.
 *   `slowModeSeconds` відповіді (немає — вимкнено) задає повільний режим кімнати й на першому читанні, і на
 *   перечитуванні; зміна повідомляється слухачам подією `slow-mode` (P14b: хто відкрив кімнату під час повільного
 *   режиму, бачить його без пушу).
 * - `subscribeRoom` — одна підписка транспорту на кімнату (лічильник підписників), лише на `channel` з історії;
 *   події проходять охоронця `isChatEvent`. `onResync` → одне перечитування історії → один `snapshot` (AC-20).
 * - З’єднання (AC-44): історія `unavailable`/`network` → `unavailable` одразу; транспорт відключений ≥10 с → `unavailable`;
 *   відновлення (історія прочиталась, транспорт на зв’язку) → `ok`.
 * - `send` / `react` / `remove` / `checkNick` — маршрути сервера; `takenNickHints` — порожньо (остаточно — `checkNick`).
 * - `report` (`POST /api/chat/reports`), `translate` (`POST /api/chat/translate {messageId, to}`), `authorPath`
 *   (`GET /api/chat/authors/:id/path`, кеш 60 с) — маршрути сервера, без делегата sim (SPEC-16 AC-42, AC-46, AC-47).
 * - Особистий канал (AC-14, AC-17, AC-18): ім’я лише від сервера (`names.whenKnown(c => c.personalPrefix + <суб’єкт>)`);
 *   суб’єкт — з сесії; після його появи/зміни (гість створюється першим відправленням) — `transport.renewToken()` ДО підписки.
 *   Подія `update {room}` іде лише до кімнати `room`.
 */
import { isChatEvent, isChatHistory, isChatMessage, parseSession, type ChatMessageLike } from '@time2fest/contracts';
import { applyChatEvent, type ChatSendRequest, type AuthorPathInfo, type ChatConnection, type ChatEvent, type ChatService } from '../contracts/chat';
import { localMessageId } from '@/lib/chat/message';
import { fail, ok, type ApiResult, type Unsubscribe } from '../result';
import type { Author, ChatMessage, Dataset, Ms, ReactionId, RoomId } from '@/lib/data/types';
import { pathFromSteps } from '@/lib/chat/authorPath';
import { errorOf } from './errors';
import { sharedChannelNames, type ChannelNames } from './channelNames';
import type { ProfileFetch, ProfileFetchResponse } from './profile';
import type { RealtimeTransport } from './realtime/types';
import { siteFetch } from './siteFetch';

export const CHAT_URLS = {
  send: '/api/chat/send',
  react: '/api/chat/react',
  nickCheck: '/api/chat/nick-check',
  reports: '/api/chat/reports',
  translate: '/api/chat/translate',
  authorPath: (authorId: string) => `/api/chat/authors/${encodeURIComponent(authorId)}/path`,
  history: (room: string) => `/api/chat/rooms/${encodeURIComponent(room)}/history`,
  message: (id: string) => `/api/chat/messages/${encodeURIComponent(id)}`,
} as const;

/** Скільки транспорт може бути відключеним, поки чат ще вважається живим (мс). */
export const DISCONNECT_GRACE_MS = 10_000;
/** Пауза перед повтором історії, поки вона не читається (мс). */
export const HISTORY_RETRY_MS = 5_000;
/** Скільки живе кеш шляху автора (мс, AC-47). */
export const AUTHOR_PATH_TTL_MS = 60_000;
/** Після помилки порожній шлях тримаємо лише стільки, щоб картка не смикала сервер щоразу; далі — нова спроба (мс). */
export const AUTHOR_PATH_RETRY_MS = 5_000;

type Method = 'GET' | 'POST' | 'DELETE';

export interface HttpChatOptions {
  fetch?: ProfileFetch;
  /** Транспорт чи його завантажувач; `null` — realtime немає (кімната без живих подій). */
  transport?: RealtimeTransport | (() => Promise<RealtimeTransport>) | null;
  /** Імена каналів від сервера (особистий канал); типово — спільні. */
  channels?: ChannelNames;
  /** Каталог для точок шляху автора (впорскується, щоб адаптер не тягнув `lib/data`); без нього шлях — порожній. */
  catalog?: () => Dataset;
  /**
   * Адреса сесії (`GET /api/auth/get-session`) для особистого каналу; впорскується з `index.ts` через
   * `@/lib/api/http/auth`, щоб передстартова збірка (там модуль підмінено) не несла адрес входу. Без неї — без особистого каналу.
   */
  sessionUrl?: string;
}

interface Room {
  channel?: string;
  list: readonly ChatMessage[] | undefined;
  /** Свої щойно надіслані, на які сервер ще не відповів (`clientId` → рядок): переживають перечитування історії. */
  pending: Map<string, ChatMessage>;
  slow: number;
  historyBad: boolean;
  transportDown: boolean;
  /** Остання повідомлена listeners стан. */
  shown: ChatConnection;
  listeners: Set<(e: ChatEvent) => void>;
  connListeners: Set<(s: ChatConnection) => void>;
  count: number;
  stop?: () => void;
  inflight?: Promise<ApiResult<readonly ChatMessage[]>>;
  retry?: ReturnType<typeof setTimeout>;
  /** Перечитати історію кімнати (поки кімната активна). */
  resync?: () => Promise<void>;
}

type PathRaw = { steps: { eventId: string; planned: boolean }[]; hidden: boolean };

/** Повільний режим: стільки залишку паузи дочікуємось самі, замість повертати текст у поле. */
export const SHORT_WAIT_MS = 3_000;

export function createHttpChat(options: HttpChatOptions = {}): ChatService {
  const doFetch: ProfileFetch = options.fetch ?? ((input, init) => siteFetch(input, init));
  const transportOpt = options.transport ?? null;
  const rooms = new Map<RoomId, Room>();
  /** Автор цього пристрою (з історії чи власного відправлення). */
  let viewerAuthorId: string | undefined;
  /** Власні реакції: id повідомлення → реакції. */
  const own = new Map<string, Set<ReactionId>>();
  const names = options.channels ?? sharedChannelNames();
  let transportPromise: Promise<RealtimeTransport | null> | undefined;
  const pathCache = new Map<string, { value: PathRaw; until: number } | { pending: true }>();

  function getTransport(): Promise<RealtimeTransport | null> {
    transportPromise ??= (async () => {
      if (!transportOpt) return null;
      return typeof transportOpt === 'function' ? transportOpt() : transportOpt;
    })().catch(() => null);
    return transportPromise;
  }

  function roomOf(id: RoomId): Room {
    let r = rooms.get(id);
    if (!r) {
      r = { list: undefined, pending: new Map(), slow: 0, historyBad: false, transportDown: false, shown: 'ok', listeners: new Set(), connListeners: new Set(), count: 0 };
      rooms.set(id, r);
    }
    return r;
  }

  async function call<T>(url: string, method: Method, body: unknown, parse: (value: unknown) => T | null): Promise<ApiResult<T>> {
    let res: ProfileFetchResponse;
    try {
      res = await doFetch(url, {
        method,
        credentials: 'include',
        ...(method === 'POST' ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) } : {}),
      });
    } catch {
      return fail('network');
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      json = undefined;
    }
    const env = json as { ok?: unknown; value?: unknown } | null | undefined;
    if (!res.ok || !env || typeof env !== 'object' || env.ok !== true) return { ok: false, error: errorOf(json, res.status) };
    const value = parse(env.value);
    return value === null ? fail('unavailable', { message: `invalid ${url} response` }) : ok(value);
  }

  // ── Проєкція дроту на `ChatMessage` ──────────────────────────────────────
  function toMessage(w: ChatMessageLike): ChatMessage {
    const m = { ...w } as unknown as ChatMessage;
    if (w.author) {
      const a = w.author as ChatMessage['author'] & { isMine?: boolean };
      const mine = a?.isMine ?? (viewerAuthorId !== undefined && a?.id === viewerAuthorId);
      m.author = { ...(a as NonNullable<ChatMessage['author']>), ...(mine ? { isMine: true } : {}) };
    }
    if (w.reactions) m.reactions = withMine(w.id, w.reactions as Record<string, { count: number; mine?: boolean }>, true);
    return m;
  }

  /** `mine` з відповіді (історія) запам’ятовуємо; широкомовні події його не мають — беремо локальне. */
  function withMine(id: string, wire: Record<string, { count: number; mine?: boolean }>, remember: boolean): NonNullable<ChatMessage['reactions']> {
    const set = own.get(id) ?? new Set<ReactionId>();
    const out: NonNullable<ChatMessage['reactions']> = {};
    for (const [k, v] of Object.entries(wire)) {
      const r = k as ReactionId;
      if (remember && v.mine === true) set.add(r);
      if (remember && v.mine === false) set.delete(r);
      out[r] = { count: v.count, mine: set.has(r) };
    }
    if (set.size) own.set(id, set);
    else own.delete(id);
    return out;
  }

  function toEvent(e: ReturnType<typeof asEvent>): ChatEvent | null {
    if (!e) return null;
    switch (e.type) {
      case 'messages':
        return { type: 'messages', messages: e.messages.map(toMessage) };
      case 'update':
        return {
          type: 'update',
          ...(e.room ? { room: e.room as RoomId } : {}),
          id: e.id,
          patch: {
            ...(e.patch.moderation ? { moderation: e.patch.moderation } : {}),
            ...(e.patch.createdAt !== undefined ? { createdAt: e.patch.createdAt } : {}),
            ...(e.patch.reactions ? { reactions: withMine(e.id, e.patch.reactions as Record<string, { count: number; mine?: boolean }>, false) } : {}),
          },
        };
      case 'deleted':
        return { type: 'deleted', id: e.id };
      case 'slow-mode':
        return { type: 'slow-mode', seconds: e.seconds };
    }
  }
  const asEvent = (x: unknown) => (isChatEvent(x) ? x : null);

  // ── Стан з’єднання кімнати ───────────────────────────────────────────────
  function setConnection(r: Room): void {
    const next: ChatConnection = r.historyBad || r.transportDown ? 'unavailable' : 'ok';
    if (next === r.shown) return;
    r.shown = next;
    for (const l of [...r.connListeners]) l(next);
  }

  // ── Історія ──────────────────────────────────────────────────────────────
  function loadHistory(room: RoomId, limit?: number): Promise<ApiResult<readonly ChatMessage[]>> {
    const r = roomOf(room);
    if (r.inflight && limit === undefined) return r.inflight;
    const q = limit ? `?limit=${limit}` : '';
    const p = (async (): Promise<ApiResult<readonly ChatMessage[]>> => {
      const res = await call(CHAT_URLS.history(room) + q, 'GET', undefined, (v) => (isChatHistory(v) ? v : null));
      if (!res.ok) {
        const c = res.error.code;
        if (c === 'unavailable' || c === 'network') {
          r.historyBad = true;
          setConnection(r);
        }
        return res;
      }
      if (res.value.viewerAuthorId) viewerAuthorId = res.value.viewerAuthorId;
      r.channel = res.value.channel;
      r.list = applyChatEvent(res.value.messages.map(toMessage), { type: 'messages', messages: [...r.pending.values()] });
      r.historyBad = false;
      const slow = res.value.slowModeSeconds ?? 0;
      if (slow !== r.slow) {
        r.slow = slow;
        emit(r, { type: 'slow-mode', seconds: slow });
      }
      setConnection(r);
      return ok(r.list);
    })();
    if (limit === undefined) {
      r.inflight = p;
      void p.finally(() => {
        if (r.inflight === p) r.inflight = undefined;
      });
    }
    return p;
  }

  const emit = (r: Room, e: ChatEvent) => {
    for (const l of [...r.listeners]) l(e);
  };

  /** Рішення модерації з особистого каналу: воно може випередити відповідь на саме відправлення. */
  const decided = new Map<string, Pick<Partial<ChatMessage>, 'moderation' | 'createdAt'>>();

  // ── Своє щойно надіслане (власник 2026-12-29): автор бачить рядок одразу, з позначкою «На перевірці» ─────────────
  function showPending(room: RoomId, req: ChatSendRequest): void {
    const r = rooms.get(room);
    if (!r?.list || !req.local) return;
    const row: ChatMessage = { id: localMessageId(req.clientId), room, kind: 'regular', text: req.text.trim(), moderation: 'held', ...req.local };
    r.pending.set(req.clientId, row);
    const ev: ChatEvent = { type: 'messages', messages: [row] };
    r.list = applyChatEvent(r.list, ev);
    emit(r, ev);
  }

  /** Прибрати тимчасовий рядок; `next` — справжнє повідомлення з відповіді стає на його місце тим самим кадром. */
  function settlePending(room: RoomId, clientId: string, next?: ChatMessage): void {
    const r = rooms.get(room);
    if (!r) return;
    const had = r.pending.delete(clientId);
    if (!r.list) return;
    const rest = had ? r.list.filter((m) => m.id !== localMessageId(clientId)) : r.list;
    // Уже в стрічці (канал кімнати встиг раніше) — рядок каналу новіший, лише позначаємо його своїм.
    const known = next && rest.find((m) => m.id === next.id);
    const row = known ? { ...known, author: next.author } : next;
    r.list = row ? applyChatEvent(rest, { type: 'messages', messages: [row] }) : rest;
    if (had || row) emit(r, had ? { type: 'snapshot', messages: r.list } : { type: 'messages', messages: row ? [row] : [] });
  }

  /** Канал кімнати приніс повідомлення раніше за відповідь на відправлення — без подвійного рядка. */
  function dropArrived(r: Room, messages: readonly ChatMessage[]): void {
    for (const [clientId, p] of [...r.pending]) {
      if (!messages.some((m) => m.author?.nick === p.author?.nick && m.text === p.text)) continue;
      r.pending.delete(clientId);
      if (!r.list) continue;
      r.list = r.list.filter((m) => m.id !== p.id);
      emit(r, { type: 'snapshot', messages: r.list });
    }
  }

  function startRoom(room: RoomId, r: Room): void {
    let stopped = false;
    let off: (() => void) | undefined;
    let offState: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let subscribedTo = '';

    const resync = async () => {
      const res = await loadHistory(room);
      if (stopped) return;
      if (!res.ok) {
        // Історія не перечиталась на живому з’єднанні: без повтору чат лишався б недоступним до перезавантаження сторінки.
        if (r.historyBad && !r.retry) {
          r.retry = setTimeout(() => {
            r.retry = undefined;
            if (!stopped) void resync();
          }, HISTORY_RETRY_MS);
        }
        return;
      }
      emit(r, { type: 'snapshot', messages: res.value });
    };
    r.resync = resync;

    const attach = (transport: RealtimeTransport, channel: string) => {
      if (stopped || subscribedTo === channel) return;
      off?.();
      subscribedTo = channel;
      off = transport.subscribe(channel, {
        onEvent: (envelope) => {
          const ev = toEvent(asEvent((envelope as { data?: unknown } | null)?.data));
          if (!ev) return;
          if (ev.type === 'slow-mode') r.slow = ev.seconds;
          if (ev.type === 'messages') dropArrived(r, ev.messages);
          if (r.list) r.list = applyChatEvent(r.list, ev);
          emit(r, ev);
        },
        onResync: () => void resync(),
      });
    };

    const watchTransport = (transport: RealtimeTransport) => {
      const apply = (state: string) => {
        if (state === 'connected') {
          if (timer) clearTimeout(timer);
          timer = undefined;
          const wasDown = r.transportDown;
          r.transportDown = false;
          setConnection(r);
          if (wasDown || r.historyBad) void resync();
        } else if (!timer && !r.transportDown) {
          // Відключення рахуємо реальним часом: це про зв’язок, а не про час сайту (машина часу його не зсуває).
          timer = setTimeout(() => {
            timer = undefined;
            r.transportDown = true;
            setConnection(r);
          }, DISCONNECT_GRACE_MS);
        }
      };
      offState = transport.onStateChange(apply);
      apply(transport.state());
    };

    const boot = async () => {
      const res = await loadHistory(room);
      if (stopped) return;
      if (!res.ok) {
        // Історія не читається: канал невідомий. Повторюємо, поки хтось слухає.
        r.retry = setTimeout(() => {
          r.retry = undefined;
          if (!stopped) void boot();
        }, HISTORY_RETRY_MS);
        return;
      }
      const transport = await getTransport();
      if (stopped || !transport) return;
      if (res.value && r.channel) attach(transport, r.channel);
      if (!offState) watchTransport(transport);
    };
    void boot();

    r.stop = () => {
      stopped = true;
      off?.();
      offState?.();
      if (timer) clearTimeout(timer);
      if (r.retry) clearTimeout(r.retry);
      r.retry = undefined;
      r.transportDown = false;
    };
  }

  // ── Особистий канал (AC-14, AC-17, AC-18) ───────────────────────────────
  const personal: {
    active: boolean;
    prefix?: string;
    /** Суб’єкт, з яким востаннє оновлювали токен підключення. */
    subject?: string;
    channel: string;
    off?: () => void;
    cancelNames?: () => void;
    chain: Promise<void>;
  } = { active: false, channel: '', chain: Promise.resolve() };

  const sessionSubject = async (): Promise<string | undefined> => {
    if (!options.sessionUrl) return undefined;
    const r = await call(options.sessionUrl, 'GET', undefined, (v) => parseSession(v));
    return r.ok ? (r.value.user?.id ?? r.value.guestId) : undefined;
  };

  /** Подія особистого каналу: лише `update` з `room` — у редюсер тієї кімнати (інші кімнати її не бачать). */
  function onPersonal(envelope: unknown): void {
    const ev = toEvent(asEvent((envelope as { data?: unknown } | null)?.data));
    if (!ev || ev.type !== 'update' || !ev.room) return;
    if (ev.patch.moderation) {
      decided.set(ev.id, { moderation: ev.patch.moderation, ...(ev.patch.createdAt !== undefined ? { createdAt: ev.patch.createdAt } : {}) });
      if (decided.size > 50) decided.delete(decided.keys().next().value as string);
    }
    const r = rooms.get(ev.room);
    if (!r) return;
    if (r.list) r.list = applyChatEvent(r.list, ev);
    emit(r, ev);
  }

  /**
   * Підписка на особистий канал активна: рішення щодо утриманого, ухвалене до неї (перша підписка не має позиції
   * в історії каналу), інакше загубилося б — кімнати зі своїм утриманим перечитують історію (SPEC-16 P16b).
   */
  function resyncHeld(): void {
    for (const r of rooms.values()) {
      if (r.count > 0 && r.list?.some((m) => m.moderation === 'held')) void r.resync?.();
    }
  }

  async function syncPersonal(): Promise<void> {
    if (!personal.active || personal.prefix === undefined) return;
    const transport = await getTransport();
    if (!transport || !personal.active) return;
    const subject = await sessionSubject();
    if (!subject || !personal.active) return;
    if (subject !== personal.subject) {
      personal.subject = subject;
      // Токен підключення мусить нести суб’єкта ДО підписки, інакше Centrifugo відповість 103.
      try {
        await transport.renewToken();
      } catch {
        /* наступне перепідключення візьме новий токен */
      }
      if (!personal.active) return;
    }
    const channel = `${personal.prefix}${subject}`;
    if (channel === personal.channel) return;
    personal.off?.();
    personal.channel = channel;
    personal.off = transport.subscribe(channel, { onEvent: onPersonal, onSubscribed: resyncHeld });
  }

  const queueSync = (): void => {
    personal.chain = personal.chain.then(syncPersonal).catch(() => undefined);
  };

  function startPersonal(): void {
    if (personal.active || !transportOpt) return;
    personal.active = true;
    personal.cancelNames = names.whenKnown((c) => {
      personal.prefix = c.personalPrefix;
      queueSync();
    });
  }

  function stopPersonal(): void {
    if (!personal.active) return;
    personal.active = false;
    personal.cancelNames?.();
    personal.cancelNames = undefined;
    personal.off?.();
    personal.off = undefined;
    personal.channel = '';
    personal.subject = undefined;
  }

  let activeRooms = 0;

  // ── Шлях автора (AC-47) ──────────────────────────────────────────────────
  const parsePath = (v: unknown): { steps: { eventId: string; planned: boolean }[]; hidden: boolean } | null => {
    const x = v as { points?: unknown; hidden?: unknown } | null;
    if (!x || typeof x !== 'object' || !Array.isArray(x.points) || typeof x.hidden !== 'boolean') return null;
    const steps: { eventId: string; planned: boolean }[] = [];
    for (const p of x.points as { eventId?: unknown; planned?: unknown }[]) {
      if (!p || typeof p.eventId !== 'string' || typeof p.planned !== 'boolean') return null;
      steps.push({ eventId: p.eventId, planned: p.planned });
    }
    return { steps, hidden: x.hidden };
  };
  const infoOf = (raw: PathRaw, at: Ms): AuthorPathInfo => {
    const data = options.catalog?.();
    return { points: data && !raw.hidden ? pathFromSteps(raw.steps, data, at) : [], hidden: raw.hidden };
  };
  async function loadPath(authorId: string, at: Ms): Promise<void> {
    pathCache.set(authorId, { pending: true });
    const res = await call(CHAT_URLS.authorPath(authorId), 'GET', undefined, parsePath);
    // Помилка (і `not_found`) — порожній шлях без довгого кешу: нова спроба невдовзі, при наступному відкритті картки.
    pathCache.set(
      authorId,
      res.ok
        ? { value: res.value, until: at + AUTHOR_PATH_TTL_MS }
        : { value: { steps: [], hidden: false }, until: at + AUTHOR_PATH_RETRY_MS },
    );
  }
  const parseTranslated = (v: unknown): string | null => {
    const x = v as { text?: unknown; from?: unknown } | null;
    return x && typeof x === 'object' && typeof x.text === 'string' ? x.text : null;
  };

  const parseMessage = (v: unknown): ChatMessage | null => (isChatMessage(v) ? toMessage(v) : null);

  return {
    history: (room, opts) => loadHistory(room, opts?.limit),
    peekRoom: (room) => rooms.get(room)?.list,
    subscribeRoom(room, onEvent, onConnection): Unsubscribe {
      const r = roomOf(room);
      r.listeners.add(onEvent);
      if (onConnection) r.connListeners.add(onConnection);
      r.count += 1;
      if (r.count === 1) {
        startRoom(room, r);
        activeRooms += 1;
        if (activeRooms === 1) startPersonal();
      }
      let done = false;
      return () => {
        if (done) return;
        done = true;
        r.listeners.delete(onEvent);
        if (onConnection) r.connListeners.delete(onConnection);
        r.count -= 1;
        if (r.count > 0) return;
        r.stop?.();
        r.stop = undefined;
        activeRooms -= 1;
        if (activeRooms === 0) stopPersonal();
      };
    },
    connection: (room) => rooms.get(room)?.shown ?? 'ok',
    slowModeSeconds: (room) => rooms.get(room)?.slow ?? 0,
    async send(req) {
      showPending(req.room, req);
      const post = () =>
        call(
          CHAT_URLS.send,
          'POST',
          { clientId: req.clientId, room: req.room, text: req.text, ...(req.replyToId ? { replyToId: req.replyToId } : {}) },
          parseMessage,
        );
      let res = await post();
      // Пауза на сервері скінчиться за мить (годинники розійшлися на частку секунди): рядок лишається в стрічці, дочікуємось
      // і надсилаємо самі - інакше коментар з’являється й зникає (власник, 2026-12-29).
      for (let i = 0; i < 2 && !res.ok && res.error.reason === 'slow-mode'; i++) {
        const wait = res.error.retryAfterMs ?? 0;
        if (wait <= 0 || wait > SHORT_WAIT_MS) break;
        await new Promise((r) => setTimeout(r, wait + 50));
        res = await post();
      }
      if (res.ok && res.value.author?.isMine) viewerAuthorId = res.value.author.id;
      // Перше відправлення створює гостя: суб’єкт з’явився чи змінився → оновити токен і підписатися на особистий канал.
      if (res.ok && personal.active) queueSync();
      // Рядок стає з відповіді одразу: утримане й відхилене в канал кімнати не йдуть (їх бачить лише автор), решта приходить
      // і каналом - тим самим id. Рішення щодо утриманого прийде в особистий канал (чи вже прийшло).
      if (res.ok) {
        const early = res.value.moderation === 'held' ? decided.get(res.value.id) : undefined;
        settlePending(req.room, req.clientId, early ? { ...res.value, ...early } : res.value);
      } else settlePending(req.room, req.clientId);
      return res;
    },
    async react(room, messageId, reaction, on) {
      const res = await call(CHAT_URLS.react, 'POST', { room, messageId, reaction, on }, () => undefined);
      if (res.ok) {
        const set = own.get(messageId) ?? new Set<ReactionId>();
        if (on) set.add(reaction);
        else set.delete(reaction);
        if (set.size) own.set(messageId, set);
        else own.delete(messageId);
      }
      return res;
    },
    remove: (_room, messageId) => call(CHAT_URLS.message(messageId), 'DELETE', undefined, () => undefined),
    report: (room, messageId) => call(CHAT_URLS.reports, 'POST', { room, messageId }, () => undefined),
    translate: (messageId, to) => call(CHAT_URLS.translate, 'POST', { messageId, to }, parseTranslated),
    checkNick: (nick) => call(CHAT_URLS.nickCheck, 'POST', { nick }, () => undefined),
    takenNickHints: () => [],
    authorPath(author: Author, at: Ms) {
      const now = at;
      const hit = pathCache.get(author.id);
      if (hit && 'pending' in hit) return undefined;
      if (hit && hit.until > now) return infoOf(hit.value, at);
      void loadPath(author.id, at);
      return undefined;
    },
  };
}

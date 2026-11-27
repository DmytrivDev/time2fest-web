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
 * - `report`, `translate`, `authorPath` — поведінка `sim` в інтеграційній збірці до SPEC-16 (`delegate`); у робочій
 *   збірці `http` імітації немає, тож `report`/`translate` дають `unavailable`, а `authorPath` — `undefined`.
 */
import { isChatEvent, isChatHistory, isChatMessage, type ChatMessageLike } from '@time2fest/contracts';
import { applyChatEvent, type ChatConnection, type ChatEvent, type ChatService } from '../contracts/chat';
import { fail, ok, type ApiResult, type Unsubscribe } from '../result';
import type { ChatMessage, Ms, ReactionId, RoomId } from '@/lib/data/types';
import { errorOf } from './auth';
import type { ProfileFetch, ProfileFetchResponse } from './profile';
import type { RealtimeTransport } from './realtime/types';

export const CHAT_URLS = {
  send: '/api/chat/send',
  react: '/api/chat/react',
  nickCheck: '/api/chat/nick-check',
  history: (room: string) => `/api/chat/rooms/${encodeURIComponent(room)}/history`,
  message: (id: string) => `/api/chat/messages/${encodeURIComponent(id)}`,
} as const;

/** Скільки транспорт може бути відключеним, поки чат ще вважається живим (мс). */
export const DISCONNECT_GRACE_MS = 10_000;
/** Пауза перед повтором історії, поки вона не читається (мс). */
export const HISTORY_RETRY_MS = 5_000;

type Method = 'GET' | 'POST' | 'DELETE';
type Delegate = Pick<ChatService, 'report' | 'translate' | 'authorPath'>;

export interface HttpChatOptions {
  fetch?: ProfileFetch;
  /** Транспорт чи його завантажувач; `null` — realtime немає (кімната без живих подій). */
  transport?: RealtimeTransport | (() => Promise<RealtimeTransport>) | null;
  /** Реалізація `report`/`translate`/`authorPath` (лише інтеграційна збірка: `sim`); без неї — `unavailable`. */
  delegate?: () => Delegate | undefined;
}

interface Room {
  channel?: string;
  list: readonly ChatMessage[] | undefined;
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
}

export function createHttpChat(options: HttpChatOptions = {}): ChatService {
  const doFetch: ProfileFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const transportOpt = options.transport ?? null;
  const rooms = new Map<RoomId, Room>();
  /** Автор цього пристрою (з історії чи власного відправлення). */
  let viewerAuthorId: string | undefined;
  /** Власні реакції: id повідомлення → реакції. */
  const own = new Map<string, Set<ReactionId>>();
  let transportPromise: Promise<RealtimeTransport | null> | undefined;
  let delegate: Delegate | undefined;
  let delegateTried = false;

  const getDelegate = (): Delegate | undefined => {
    if (!delegateTried) {
      delegateTried = true;
      delegate = options.delegate?.();
    }
    return delegate;
  };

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
      r = { list: undefined, slow: 0, historyBad: false, transportDown: false, shown: 'ok', listeners: new Set(), connListeners: new Set(), count: 0 };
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
          id: e.id,
          patch: {
            ...(e.patch.moderation ? { moderation: e.patch.moderation } : {}),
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
      r.list = res.value.messages.map(toMessage);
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

  function startRoom(room: RoomId, r: Room): void {
    let stopped = false;
    let off: (() => void) | undefined;
    let offState: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let subscribedTo = '';

    const resync = async () => {
      const res = await loadHistory(room);
      if (stopped || !res.ok) return;
      emit(r, { type: 'snapshot', messages: res.value });
    };

    const attach = (transport: RealtimeTransport, channel: string) => {
      if (stopped || subscribedTo === channel) return;
      off?.();
      subscribedTo = channel;
      off = transport.subscribe(channel, {
        onEvent: (envelope) => {
          const ev = toEvent(asEvent((envelope as { data?: unknown } | null)?.data));
          if (!ev) return;
          if (ev.type === 'slow-mode') r.slow = ev.seconds;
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

  const parseMessage = (v: unknown): ChatMessage | null => (isChatMessage(v) ? toMessage(v) : null);

  return {
    history: (room, opts) => loadHistory(room, opts?.limit),
    peekRoom: (room) => rooms.get(room)?.list,
    subscribeRoom(room, onEvent, onConnection): Unsubscribe {
      const r = roomOf(room);
      r.listeners.add(onEvent);
      if (onConnection) r.connListeners.add(onConnection);
      r.count += 1;
      if (r.count === 1) startRoom(room, r);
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
      };
    },
    connection: (room) => rooms.get(room)?.shown ?? 'ok',
    slowModeSeconds: (room) => rooms.get(room)?.slow ?? 0,
    async send(req) {
      const res = await call(
        CHAT_URLS.send,
        'POST',
        { clientId: req.clientId, room: req.room, text: req.text, ...(req.replyToId ? { replyToId: req.replyToId } : {}) },
        parseMessage,
      );
      if (res.ok && res.value.author?.isMine) viewerAuthorId = res.value.author.id;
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
    async report(room, messageId) {
      const d = getDelegate();
      return d ? d.report(room, messageId) : fail('unavailable', { message: 'report is not wired (SPEC-16)' });
    },
    async translate(messageId, text, from, to) {
      const d = getDelegate();
      return d ? d.translate(messageId, text, from, to) : fail('unavailable', { message: 'translate is not wired (SPEC-16)' });
    },
    checkNick: (nick) => call(CHAT_URLS.nickCheck, 'POST', { nick }, () => undefined),
    takenNickHints: () => [],
    authorPath: (author, at: Ms) => getDelegate()?.authorPath(author, at),
  };
}

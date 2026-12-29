/**
 * Адаптер `http` домену `checkout` (SPEC-17, AC-2, EC-17). Рецепт — `docs/backend/frontend-seam.md` §6.0 (як `chat.ts`):
 * `credentials: 'include'`, відповіді перевіряють безzod-охоронці `@time2fest/contracts` (`checkoutGuard`), помилки — `errorOf`.
 * - `start` — `POST /api/checkout` (без ціни в тілі, NFR-5); `status` — `GET /api/orders/:id`; `cancel` —
 *   `POST /api/orders/:id/cancel`; `open` — `GET /api/me/orders?open=1`.
 * - `subscribe` — події `order` особистого каналу замовлень акаунта. Ім’я каналу лише від сервера: префікс особистого
 *   каналу `user:<р>#` (SPEC-16 `personalPrefix`) → `orders:<р>user#` + id користувача (ряд `orders` реєстру каналів, [П-13]).
 *   Гість (немає акаунта) і розбіжний префікс — без підписки: лишається опитування `status()`. Відновлення з’єднання —
 *   перечитування незавершених замовлень → подія на кожне.
 * - `baseUrl` — префікс адрес (`''` — той самий origin, як передстартова збірка). `dev` немає: підтверджує вебхук.
 */
import {
  isCheckoutStartResponse,
  isFinalOrder,
  isGiftClaimResult,
  isGiftList,
  isGiftPublic,
  isOrder,
  isOrderEvent,
  isOrderList,
  parseSession,
  type Gift,
  type GiftClaimResult,
  type GiftPublic,
  type Order,
} from '@time2fest/contracts';
import type { CheckoutService } from '../contracts/checkout';
import { fail, ok, type ApiResult } from '../result';
import { errorOf } from './errors';
import { sharedChannelNames, type ChannelNames } from './channelNames';
import type { ProfileFetch, ProfileFetchResponse } from './profile';
import type { RealtimeTransport } from './realtime/types';
import { siteFetch } from './siteFetch';

export const CHECKOUT_URLS = {
  start: '/api/checkout',
  status: (orderId: string) => `/api/orders/${encodeURIComponent(orderId)}`,
  cancel: (orderId: string) => `/api/orders/${encodeURIComponent(orderId)}/cancel`,
  open: '/api/me/orders?open=1',
  gifts: '/api/me/gifts',
  giftLookup: '/api/gifts/lookup',
  giftClaim: '/api/gifts/claim',
} as const;

/** Адреса читання сесії (акаунт для особистого каналу); та сама, що в адаптері входу, але без його модуля — див. `./errors`. */
const SESSION_READ_URL = '/api/auth/get-session';

type Method = 'GET' | 'POST';

export interface HttpCheckoutOptions {
  fetch?: ProfileFetch;
  /** Префікс адрес запитів; `''` (типово) — той самий origin. */
  baseUrl?: string;
  /** Транспорт чи його завантажувач; `null` — realtime немає (лише опитування). */
  transport?: RealtimeTransport | (() => Promise<RealtimeTransport>) | null;
  /** Імена каналів від сервера; типово — спільні. */
  channels?: ChannelNames;
  /** Адреса сесії (визначає акаунт для особистого каналу); типово — адреса входу. */
  sessionUrl?: string;
  /**
   * Опитування своїх незавершених замовлень, поки слухач підписаний: гість не має особистого каналу (передстартовий сайт —
   * і транспорту), тож без нього вікно не дізналось би, що оплату підтверджено. Починається зі старту оплати чи `open()`
   * з незавершеним замовленням і триває, доки такі є. Типово вимкнено.
   */
  pollOpen?: boolean;
  /** Пауза між опитуваннями (мс). */
  pollMs?: number;
}

/** `user:<р>#` → `orders:<р>user#`; інший вигляд — `null` (підписки немає). */
export function ordersPrefixOf(personalPrefix: string): string | null {
  const m = /^user:(.*)#$/.exec(personalPrefix);
  return m ? `orders:${m[1]}user#` : null;
}

export function createHttpCheckout(options: HttpCheckoutOptions = {}): CheckoutService {
  const doFetch: ProfileFetch = options.fetch ?? ((input, init) => siteFetch(input, init));
  const base = options.baseUrl ?? '';
  const transportOpt = options.transport ?? null;
  const names = options.channels ?? sharedChannelNames();
  const sessionUrl = options.sessionUrl ?? SESSION_READ_URL;

  const listeners = new Set<(o: Order) => void>();
  let live: { stop(): void } | null = null;
  let transportPromise: Promise<RealtimeTransport | null> | undefined;

  function getTransport(): Promise<RealtimeTransport | null> {
    transportPromise ??= (async () => {
      if (!transportOpt) return null;
      return typeof transportOpt === 'function' ? transportOpt() : transportOpt;
    })().catch(() => null);
    return transportPromise;
  }

  async function call<T>(url: string, method: Method, body: unknown, parse: (value: unknown) => T | null): Promise<ApiResult<T>> {
    let res: ProfileFetchResponse;
    try {
      res = await doFetch(`${base}${url}`, {
        method,
        credentials: 'include',
        ...(method === 'GET' ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }),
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

  const parseOrder = (v: unknown): Order | null => (isOrder(v) ? (v as Order) : null);
  const parseStart = (v: unknown) => (isCheckoutStartResponse(v) ? (v as { order: Order; checkoutUrl: string }) : null);
  const parseList = (v: unknown): readonly Order[] | null => (isOrderList(v) ? (v as Order[]) : null);

  const parseGifts = (v: unknown): readonly Gift[] | null => (isGiftList(v) ? (v as Gift[]) : null);
  const parseGiftPublic = (v: unknown): GiftPublic | null => (isGiftPublic(v) ? (v as GiftPublic) : null);
  const parseClaim = (v: unknown): GiftClaimResult | null => (isGiftClaimResult(v) ? (v as GiftClaimResult) : null);

  const emit = (o: Order) => {
    for (const l of [...listeners]) l(o);
  };

  // Опитування незавершених замовлень (`pollOpen`): замовлення, що зникло зі списку незавершених, — перечитуємо й сповіщаємо.
  const tracked = new Set<string>();
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  const pollMs = options.pollMs ?? 3000;

  function schedulePoll(): void {
    if (!options.pollOpen || pollTimer !== undefined || tracked.size === 0 || listeners.size === 0) return;
    pollTimer = setTimeout(() => {
      pollTimer = undefined;
      void pollOnce();
    }, pollMs);
  }

  async function pollOnce(): Promise<void> {
    const list = await call(CHECKOUT_URLS.open, 'GET', undefined, parseList);
    if (list.ok) {
      const openIds = new Set(list.value.map((o) => o.id));
      for (const o of list.value) emit(o);
      for (const id of [...tracked]) {
        if (openIds.has(id)) continue;
        const one = await call(CHECKOUT_URLS.status(id), 'GET', undefined, parseOrder);
        if (one.ok) {
          emit(one.value);
          tracked.delete(id);
        } else if (one.error.code === 'not_found') tracked.delete(id);
      }
    }
    schedulePoll();
  }

  function track(orders: readonly Order[]): void {
    for (const o of orders) if (!isFinalOrder(o.status)) tracked.add(o.id);
    schedulePoll();
  }

  async function accountId(): Promise<string | null> {
    const r = await call(sessionUrl, 'GET', undefined, parseSession as (v: unknown) => { user?: { id: string } | null } | null);
    return r.ok && r.value ? (r.value.user?.id ?? null) : null;
  }

  async function resync(): Promise<void> {
    const r = await call(CHECKOUT_URLS.open, 'GET', undefined, parseList);
    if (r.ok) for (const o of r.value) emit(o);
  }

  function startLive(): { stop(): void } {
    let stopped = false;
    let off: (() => void) | undefined;
    let cancelNames: (() => void) | undefined;
    let channel = '';

    const attach = async (transport: RealtimeTransport, prefix: string) => {
      const id = await accountId();
      if (stopped || !id) return; // гість — без каналу, опитування
      const next = `${prefix}${id}`;
      if (next === channel) return;
      off?.();
      channel = next;
      off = transport.subscribe(next, {
        onEvent: (envelope) => {
          const data = (envelope as { data?: unknown } | null)?.data;
          if (isOrderEvent(data)) emit((data as { order: Order }).order);
        },
        onResync: () => void resync(),
      });
    };

    void (async () => {
      const transport = await getTransport();
      if (stopped || !transport) return;
      cancelNames = names.whenKnown((c) => {
        const prefix = ordersPrefixOf(c.personalPrefix);
        if (prefix !== null) void attach(transport, prefix);
      });
    })();

    return {
      stop() {
        stopped = true;
        cancelNames?.();
        off?.();
        off = undefined;
      },
    };
  }

  return {
    start: async (req) => {
      let r = await call(CHECKOUT_URLS.start, 'POST', req, parseStart);
      // A server that predates the optional `marketing` field refuses the strict body before doing anything; the
      // purchase must never depend on ad measurement, so the same start is sent once more without it.
      if (!r.ok && r.error.code === 'validation' && req.marketing !== undefined) {
        const { marketing: _drop, ...plain } = req;
        void _drop;
        r = await call(CHECKOUT_URLS.start, 'POST', plain, parseStart);
      }
      if (r.ok) track([r.value.order]);
      return r;
    },
    status: (orderId) => call(CHECKOUT_URLS.status(orderId), 'GET', undefined, parseOrder),
    cancel: (orderId) => call(CHECKOUT_URLS.cancel(orderId), 'POST', {}, parseOrder),
    open: async () => {
      const r = await call(CHECKOUT_URLS.open, 'GET', undefined, parseList);
      if (r.ok) track(r.value);
      return r;
    },
    gifts: () => call(CHECKOUT_URLS.gifts, 'GET', undefined, parseGifts),
    giftLookup: (token) => call(CHECKOUT_URLS.giftLookup, 'POST', { token }, parseGiftPublic),
    giftClaim: (token) => call(CHECKOUT_URLS.giftClaim, 'POST', { token }, parseClaim),
    subscribe(onUpdate) {
      listeners.add(onUpdate);
      live ??= startLive();
      return () => {
        if (!listeners.delete(onUpdate) || listeners.size > 0) return;
        live?.stop();
        live = null;
        clearTimeout(pollTimer);
        pollTimer = undefined;
      };
    },
  };
}

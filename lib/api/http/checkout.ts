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
import { isCheckoutStartResponse, isOrder, isOrderEvent, isOrderList, parseSession, type Order } from '@time2fest/contracts';
import type { CheckoutService } from '../contracts/checkout';
import { fail, ok, type ApiResult } from '../result';
import { AUTH_URLS, errorOf } from './auth';
import { sharedChannelNames, type ChannelNames } from './channelNames';
import type { ProfileFetch, ProfileFetchResponse } from './profile';
import type { RealtimeTransport } from './realtime/types';

export const CHECKOUT_URLS = {
  start: '/api/checkout',
  status: (orderId: string) => `/api/orders/${encodeURIComponent(orderId)}`,
  cancel: (orderId: string) => `/api/orders/${encodeURIComponent(orderId)}/cancel`,
  open: '/api/me/orders?open=1',
} as const;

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
}

/** `user:<р>#` → `orders:<р>user#`; інший вигляд — `null` (підписки немає). */
export function ordersPrefixOf(personalPrefix: string): string | null {
  const m = /^user:(.*)#$/.exec(personalPrefix);
  return m ? `orders:${m[1]}user#` : null;
}

export function createHttpCheckout(options: HttpCheckoutOptions = {}): CheckoutService {
  const doFetch: ProfileFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const base = options.baseUrl ?? '';
  const transportOpt = options.transport ?? null;
  const names = options.channels ?? sharedChannelNames();
  const sessionUrl = options.sessionUrl ?? AUTH_URLS.session;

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

  const emit = (o: Order) => {
    for (const l of [...listeners]) l(o);
  };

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
    start: (req) => call(CHECKOUT_URLS.start, 'POST', req, parseStart),
    status: (orderId) => call(CHECKOUT_URLS.status(orderId), 'GET', undefined, parseOrder),
    cancel: (orderId) => call(CHECKOUT_URLS.cancel(orderId), 'POST', {}, parseOrder),
    open: () => call(CHECKOUT_URLS.open, 'GET', undefined, parseList),
    subscribe(onUpdate) {
      listeners.add(onUpdate);
      live ??= startLive();
      return () => {
        if (!listeners.delete(onUpdate) || listeners.size > 0) return;
        live?.stop();
        live = null;
      };
    },
  };
}

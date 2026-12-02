/**
 * Адаптер `sim` домену «Оплата» (`docs/backend/frontend-seam.md`, E4): процес замовлення Новорічного паса. Імітує Creem
 * (перехід на оплату й назад) і вебхук:
 *   start → `open` → через «перехід» (`PAY_ROUNDTRIP_MS`) результат з тестової панелі
 *   (`testControls.payResult`): `pending` (підтвердження через `PENDING_CONFIRM_MS` часу сайту) | `declined` | `paid`.
 * Результат видає «сервер», тобто цей файл: гість без входу в акаунт НЕ входить (рішення власника 2026-11-13) — пас
 * записано на пошту з оплати й працює на цьому пристрої одразу (`grantDevicePass`), а до акаунта приєднується один раз —
 * до першого, у який увійдуть з цією поштою (код чи Google; рішення 2026-11-14). Тостів сезону немає.
 * Незавершені замовлення (`open`, `pending`) живуть у `localStorage['t2f:orders:v1']` — переживають перезавантаження.
 * Події замовлень ідуть підписникам СИНХРОННО (як вебхук → канал): вікна оновлюються в тому ж такті таймера.
 */
import { fail, ok } from '../result';
import { isFinalOrder, LEGAL_TEXT_VERSIONS, type CheckoutService, type Order } from '../contracts/checkout';
import type { Ms } from '@/lib/data/types';
import { normalizeEmail } from '@/lib/auth/email';
import { PAY_ROUNDTRIP_MS, PENDING_CONFIRM_MS, SIM_PASS_PRICE_CENTS, SIM_PASS_PRICE_VERSION } from '@/lib/offers/paySim';
import { safeGet, safeRemove, safeSet } from '@/lib/storage/safe';
import { emailHasPass, useAuthStore } from '@/stores/auth';
import { useTestControls } from '@/stores/testControls';

export const ORDERS_STORAGE_KEY = 't2f:orders:v1';

const orders = new Map<string, Order>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const listeners = new Set<(o: Order) => void>();
let loaded = false;
let siteNow: () => Ms = () => Date.now();
let priceVersion = SIM_PASS_PRICE_VERSION;

/** Тести: «змінилась ціна» — версія, яку знає імітований сервер. */
export function setSimPriceVersion(v: number): void {
  priceVersion = v;
}

/** Годинник сайту (машина часу тестової збірки) для «чекаємо підтвердження» і часу тосту. */
export function setCheckoutClock(now: () => Ms): void {
  siteNow = now;
}

function load(): void {
  if (loaded) return;
  loaded = true;
  let saved: Order[] = [];
  try {
    const raw = JSON.parse(safeGet('local', ORDERS_STORAGE_KEY) ?? '[]') as unknown;
    if (Array.isArray(raw)) saved = raw as Order[];
  } catch {
    // пошкоджене сховище — без незавершених оплат
  }
  for (const o of saved) if (o && typeof o.id === 'string' && typeof o.clientId === 'string' && !isFinalOrder(o.status)) orders.set(o.id, o);
}

function save(): void {
  const open = [...orders.values()].filter((o) => !isFinalOrder(o.status));
  if (open.length) safeSet('local', ORDERS_STORAGE_KEY, JSON.stringify(open));
  else safeRemove('local', ORDERS_STORAGE_KEY);
}

function put(o: Order): Order {
  orders.set(o.id, o);
  save();
  listeners.forEach((l) => l(o));
  return o;
}

function schedule(id: string, ms: number): void {
  clearTimeout(timers.get(id));
  timers.set(
    id,
    setTimeout(() => {
      timers.delete(id);
      settle(id);
    }, ms),
  );
}

/** «Повернення з Creem»: результат з тестової панелі. */
function settle(id: string): void {
  const o = orders.get(id);
  if (!o || o.status !== 'open') return;
  const result = useTestControls.getState().payResult;
  if (result === 'pending') put({ ...o, status: 'pending', pendingSince: siteNow(), updatedAt: Date.now() });
  else if (result === 'declined') put({ ...o, status: 'declined', pendingSince: undefined, updatedAt: Date.now() });
  else if (result === 'expired') put({ ...o, status: 'expired', pendingSince: undefined, updatedAt: Date.now() });
  else complete(id);
}

/** «Вебхук: оплачено» — видати результат за продуктом. */
function complete(id: string): void {
  const o = orders.get(id);
  if (!o || isFinalOrder(o.status)) return;
  const now = Date.now();
  const auth = useAuthStore.getState();
  if (auth.user) auth.grantPass(auth.user.email, now);
  else auth.grantDevicePass(normalizeEmail(o.email ?? ''), now);
  put({ ...o, status: 'paid', pendingSince: undefined, updatedAt: now });
}

/** «Чекаємо підтвердження» → підтверджено, коли минув `PENDING_CONFIRM_MS` часу сайту (`CheckoutSettler`). */
export function confirmDueOrders(now: Ms): Order[] {
  load();
  const done: Order[] = [];
  for (const o of [...orders.values()]) {
    if (o.status !== 'pending' || o.pendingSince === undefined || now - o.pendingSince < PENDING_CONFIRM_MS) continue;
    complete(o.id);
    done.push(orders.get(o.id)!);
  }
  return done;
}

/** Тестова кнопка «повернути гроші» (у `http` — Creem і вебхук): сплачене замовлення вікна → `refunded`. */
export function simRefundOrder(clientId: string): void {
  load();
  for (const o of orders.values()) if (o.clientId === clientId && o.status === 'paid') put({ ...o, status: 'refunded', updatedAt: Date.now() });
}

/** Тестова кнопка «підтвердити» (у `http` — вебхук): замовлення вікна з цим `clientId`. */
export function simConfirmOrder(clientId: string): void {
  load();
  for (const o of orders.values()) if (o.clientId === clientId && o.status === 'pending') complete(o.id);
}

/** Після перезавантаження: перерваний «перехід на оплату» довести до результату (без другої оплати). */
export function resumeOpenOrders(): void {
  load();
  for (const o of orders.values()) if (o.status === 'open' && !timers.has(o.id)) schedule(o.id, PAY_ROUNDTRIP_MS);
}

/** Тести: «перезавантаження» вкладки — пам’ять процесу оплати порожня, у сховищі лишились незавершені замовлення. */
export function reloadSimCheckoutForTest(): void {
  timers.forEach((t) => clearTimeout(t));
  timers.clear();
  orders.clear();
  loaded = false;
  priceVersion = SIM_PASS_PRICE_VERSION;
}

/** «Скинути стан гостя»: забути замовлення пристрою. */
export function resetSimCheckout(): void {
  timers.forEach((t) => clearTimeout(t));
  timers.clear();
  orders.clear();
  priceVersion = SIM_PASS_PRICE_VERSION;
  safeRemove('local', ORDERS_STORAGE_KEY);
}

export function createSimCheckout(): CheckoutService {
  return {
    async start(req) {
      load();
      // Купівля — лише після входу (SPEC-19, AC-22): без акаунта сервер відповідає `sign-in-required` — раніше за решту перевірок.
      const user = useAuthStore.getState().user;
      if (!user) return fail('unauthorized', { reason: 'sign-in-required' });
      const c = req.consent as Partial<Record<'age18' | 'immediateSupply' | 'textVersion', unknown>> | undefined;
      if (!c || c.age18 !== true || c.immediateSupply !== true || typeof c.textVersion !== 'string' || !LEGAL_TEXT_VERSIONS.includes(c.textVersion)) {
        return fail('validation', { reason: 'consent' });
      }
      const same = [...orders.values()].find((o) => o.clientId === req.clientId && !isFinalOrder(o.status));
      if (same) return ok({ order: same, checkoutUrl: '#sim-checkout' });
      if (req.priceVersion !== priceVersion) return fail('conflict', { reason: 'price-changed' });
      const email = user.email;
      if (emailHasPass(useAuthStore.getState(), email)) return fail('conflict', { reason: 'pass-owned' });
      const now = Date.now();
      const order = put({
        id: `ord-${req.clientId}`,
        clientId: req.clientId,
        product: req.product,
        status: 'open',
        price: { amount: SIM_PASS_PRICE_CENTS, currency: 'USD' },
        priceVersion,
        createdAt: now,
        updatedAt: now,
        email: normalizeEmail(email),
      });
      schedule(order.id, PAY_ROUNDTRIP_MS);
      return ok({ order, checkoutUrl: '#sim-checkout' });
    },
    async status(orderId) {
      load();
      // Тестові замовлення для сторінки повернення з Creem (`/pass/?order=demo-paid` тощо) — лише стан, без наслідків.
      const demo = /^demo-(open|pending|paid|declined|cancelled|expired|refunded)$/.exec(orderId);
      if (demo) {
        const now = Date.now();
        return ok({ id: orderId, clientId: orderId, product: { kind: 'pass' }, status: demo[1] as Order['status'], createdAt: now, updatedAt: now });
      }
      const o = orders.get(orderId);
      return o ? ok(o) : fail('not_found');
    },
    subscribe(onUpdate) {
      listeners.add(onUpdate);
      return () => listeners.delete(onUpdate);
    },
    async cancel(orderId) {
      load();
      const o = orders.get(orderId);
      if (!o) return fail('not_found');
      if (o.status === 'paid' || o.status === 'refunded') return fail('conflict', { reason: 'already-paid' });
      if (isFinalOrder(o.status)) return ok(o);
      clearTimeout(timers.get(orderId));
      timers.delete(orderId);
      return ok(put({ ...o, status: 'cancelled', pendingSince: undefined, updatedAt: Date.now() }));
    },
    async open() {
      load();
      return ok([...orders.values()].filter((o) => !isFinalOrder(o.status)));
    },
    dev: { setClock: setCheckoutClock, confirm: simConfirmOrder, refund: simRefundOrder, reset: resetSimCheckout },
  };
}

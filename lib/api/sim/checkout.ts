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
import { grantSimStreamer, simIsStreamer, SIM_STREAMER_PRICE_CENTS, SIM_STREAMER_PRICE_VERSION } from './streamers';
import { isFinalOrder, LEGAL_TEXT_VERSIONS, type CheckoutService, type Gift, type GiftPublic, type Order } from '../contracts/checkout';
import { giftLinkOf, GIFT_NAME_MAX, GIFT_SIGNATURE_MAX, type GiftLocale } from '@time2fest/contracts';
import type { Ms } from '@/lib/data/types';
import { isStreamerProduct } from '@/lib/streamers/product';
import { normalizeEmail } from '@/lib/auth/email';
import { PAY_ROUNDTRIP_MS, PENDING_CONFIRM_MS, SIM_PASS_PRICE_CENTS, SIM_PASS_PRICE_VERSION } from '@/lib/offers/paySim';
import { safeGet, safeRemove, safeSet } from '@/lib/storage/safe';
import { emailHasPass, useAuthStore } from '@/stores/auth';
import { useTestControls } from '@/stores/testControls';

export const ORDERS_STORAGE_KEY = 't2f:orders:v1';
/** Імітований «сервер» подарунків (SPEC-26): подарунки з токенами живуть у сховищі пристрою — посилання можна відкрити в цій же вкладці. */
export const SIM_GIFTS_STORAGE_KEY = 't2f:sim-gifts:v1';

interface SimGift extends Gift {
  token: string;
  buyerEmail: string;
  activatedBy?: string;
}

function readGifts(): SimGift[] {
  try {
    const raw = JSON.parse(safeGet('local', SIM_GIFTS_STORAGE_KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? (raw as SimGift[]) : [];
  } catch {
    return [];
  }
}
function writeGifts(list: SimGift[]): void {
  safeSet('local', SIM_GIFTS_STORAGE_KEY, JSON.stringify(list));
}
function updateGift(id: string, patch: Partial<SimGift>): void {
  writeGifts(readGifts().map((g) => (g.id === id ? { ...g, ...patch } : g)));
}
/** Як сервер ([Г3]): без керівних і невидимих символів, пробіли — один, обрізка за кодовими точками. */
function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  // eslint-disable-next-line no-control-regex -- як сервер: керівні символи прибираємо
  const s = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  return [...s].slice(0, max).join('').trim();
}
const simToken = () => {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
function wireGift(sg: SimGift): Gift {
  const g: Partial<SimGift> = { ...sg };
  delete g.token;
  delete g.buyerEmail;
  delete g.activatedBy;
  return sg.status === 'ready' ? { ...(g as Gift), link: giftLinkOf(window.location.origin, sg.locale, sg.token) } : (g as Gift);
}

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
  if (o.gift) {
    updateGift(o.gift.id, { status: 'ready', paidAt: now });
    put({ ...o, status: 'paid', pendingSince: undefined, updatedAt: now });
    return;
  }
  const auth = useAuthStore.getState();
  if (auth.user) {
    auth.grantPass(auth.user.email, now);
    if (isStreamerProduct(o.product)) grantSimStreamer(auth.user.email, 'purchase');
  } else auth.grantDevicePass(normalizeEmail(o.email ?? ''), now);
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
  for (const o of orders.values()) {
    if (o.clientId !== clientId || o.status !== 'paid') continue;
    if (o.gift) {
      const g = readGifts().find((x) => x.id === o.gift!.id);
      updateGift(o.gift.id, { refunded: true, ...(g?.status === 'ready' ? { status: 'revoked' as const } : {}) });
    }
    put({ ...o, status: 'refunded', updatedAt: Date.now() });
  }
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
  safeRemove('local', SIM_GIFTS_STORAGE_KEY);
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
      // Пас стрімера (SPEC-27): своя ціна, звичайний пас не заважає, подарувати його не можна.
      const streamer = isStreamerProduct(req.product);
      if (streamer && req.gift) return fail('validation');
      if (req.priceVersion !== (streamer ? SIM_STREAMER_PRICE_VERSION : priceVersion)) return fail('conflict', { reason: 'price-changed' });
      const email = user.email;
      // Подарунок (SPEC-26 [Г2]): пас покупця не перевіряємо — купити другові можна й маючи свій.
      const giftReq = req.gift;
      const signature = giftReq ? cleanText(giftReq.signature, GIFT_SIGNATURE_MAX) : '';
      const owned = streamer ? simIsStreamer(email) : emailHasPass(useAuthStore.getState(), email);
      if (!giftReq && owned) return fail('conflict', { reason: 'pass-owned' });
      const now = Date.now();
      let gift: { id: string } | undefined;
      if (giftReq) {
        const recipientName = cleanText(giftReq.recipientName, GIFT_NAME_MAX);
        const locale: GiftLocale = req.locale ?? 'en';
        const g: SimGift = {
          id: `gift-${req.clientId}`,
          orderId: `ord-${req.clientId}`,
          status: 'pending',
          ...(recipientName ? { recipientName } : {}),
          ...(signature ? { signature } : {}),
          locale,
          createdAt: now,
          refunded: false,
          token: simToken(),
          buyerEmail: normalizeEmail(email),
        };
        writeGifts([...readGifts(), g]);
        gift = { id: g.id };
      }
      const order = put({
        ...(gift ? { gift } : {}),
        id: `ord-${req.clientId}`,
        clientId: req.clientId,
        product: req.product,
        status: 'open',
        price: { amount: streamer ? SIM_STREAMER_PRICE_CENTS : SIM_PASS_PRICE_CENTS, currency: 'USD' },
        priceVersion: req.priceVersion,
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
    async gifts() {
      const user = useAuthStore.getState().user;
      if (!user) return fail('unauthorized', { reason: 'sign-in-required' });
      const me = normalizeEmail(user.email);
      return ok(readGifts().filter((g) => g.buyerEmail === me && g.status !== 'pending').map(wireGift));
    },
    async giftLookup(token) {
      const g = readGifts().find((x) => x.token === token);
      if (!g || g.status === 'pending') return fail('not_found');
      const pub: GiftPublic = { status: g.status, ...(g.signature ? { signature: g.signature } : {}), locale: g.locale, ...(g.recipientName ? { recipientName: g.recipientName } : {}) };
      return ok(pub);
    },
    async giftClaim(token) {
      const auth = useAuthStore.getState();
      if (!auth.user) return fail('unauthorized', { reason: 'sign-in-required' });
      const g = readGifts().find((x) => x.token === token);
      if (!g || g.status === 'pending') return fail('not_found');
      const me = normalizeEmail(auth.user.email);
      if (g.status === 'activated') return g.activatedBy === me ? ok({ status: 'activated' as const }) : fail('conflict', { reason: 'gift-used' });
      if (g.status === 'revoked') return fail('conflict', { reason: 'gift-revoked' });
      if (emailHasPass(auth, me)) return fail('conflict', { reason: 'pass-owned' });
      const now = Date.now();
      updateGift(g.id, { status: 'activated', activatedAt: now, activatedBy: me });
      auth.grantPass(auth.user.email, g.paidAt ?? now);
      return ok({ status: 'activated' as const });
    },
    dev: { setClock: setCheckoutClock, confirm: simConfirmOrder, refund: simRefundOrder, reset: resetSimCheckout },
  };
}

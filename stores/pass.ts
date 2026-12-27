/**
 * Оформлення Новорічного пасу (імітація оплати, рішення власника 2026-10-30).
 * Одне оформлення на вкладку: сторінка `/pass/` і вікно під трансляцією показують той самий стан, тож людина, що
 * закрила вікно на «Чекаємо підтвердження», побачить пас, щойно оплату підтвердять (`PassPaymentWatcher`).
 *
 * Купівля — лише після входу в самій картці (рішення власника 2026-12-02, SPEC-19): Google або пошта з кодом (`useAuthFlow`);
 * гостьової оплати з email немає, сервер без акаунта з підтвердженою поштою відповідає `unauthorized/sign-in-required` —
 * тоді картка вертається до кроків входу без помилки оплати.
 * Старт оплати, що не вдався (мережа, оплату вимкнено), — `startFailed`; замовлення, що закрилось неоплаченим, — `expired`.
 * Результат оплати — перемикач тестової збірки (`stores/testControls.payResult`): `pending` → «Чекаємо підтвердження»
 * (підтверджується через `PASS_CONFIRM_MS` часу сайту), `declined` → «Оплата не пройшла», решта → «Пас активний».
 * Поки оплата йде («opening», «pending»), стан зберігається в `localStorage` (`t2f:pass-flow:v1`), щоб після
 * перезавантаження оплата довелась до кінця, а не почалась удруге (перевірка сайту 2026-11-09, A-1). Відновлює
 * `PassPaymentWatcher` після монтування (`resumePassFlow`), щоб розмітка гідратації була однакова.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { getService } from '@/lib/api/services';
import { GIFT_NAME_MAX, GIFT_SIGNATURE_MAX, LEGAL_TEXT_VERSIONS, type CheckoutConsent, type GiftStart } from '@/lib/api/contracts/checkout';
import { siteState } from '@/lib/api/hooks/site';
import { currentStreamerProduct, refreshDirectory, streamerActivated } from '@/lib/api/hooks/streamers';
import { passPriceVersion } from '@/lib/offers/prices';
import { isStreamerProduct, STREAMER_PRODUCT } from '@/lib/streamers/product';
import { passReturnPath } from '@/lib/pass/buyLinks';
import { authActions, authSession } from '@/lib/api/hooks/auth';
import type { Ms } from '@/lib/data/types';
import { defaultTimeLocale } from '@/lib/i18n/time';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';
import { PENDING_CONFIRM_MS } from '@/lib/offers/paySim';
import { safeJsonStorage } from '@/lib/storage/safe';
import { PASS_CURRENCY, PASS_ITEM, PASS_VALUE, trackEventBeforeLeave, trackPassPurchase } from '@/lib/analytics/track';
import { marketingStartFields, trackMetaInitiateCheckout } from '@/lib/analytics/metaPixel';
import { funnelPaid, funnelStep, withFunnelMark } from '@/lib/analytics/funnel';
import { useGuestStore } from '@/stores/guest';


const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Куди можна перевести покупця (S17-03): лише `https://creem.io` чи його піддомен; сторінка фейкового Creem на loopback —
 * лише коли й сам сайт відкрито на loopback (локальні й e2e-збірки), тож на робочому домені її не буде.
 */
export function isPayPageUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.username !== '' || url.password !== '') return false;
  const host = url.hostname.toLowerCase();
  if (url.protocol === 'https:' && (host === 'creem.io' || host.endsWith('.creem.io'))) return true;
  const here = typeof window === 'undefined' ? '' : window.location.hostname.toLowerCase();
  return (url.protocol === 'http:' || url.protocol === 'https:') && LOOPBACK_HOSTS.has(host) && LOOPBACK_HOSTS.has(here);
}

export type PassPhase = 'form' | 'google' | 'opening' | 'pending' | 'failed' | 'startFailed' | 'expired' | 'success' | 'giftReady';

/** Який пас: собі, другові в подарунок (SPEC-26) чи пас для стрімера (SPEC-27). */
export type PassMode = 'self' | 'gift' | 'streamer';
/** Режим зі сховища; незнайоме значення - «Собі». */
const savedMode = (m: unknown): PassMode => (m === 'gift' || m === 'streamer' ? m : 'self');

/** Поля подарунка: ім’я друга й підпис дарувальника (обидва необов’язкові, на сертифікаті). */
export interface GiftFields {
  recipientName: string;
  signature: string;
}

/** Підпис і ім’я так, як їх прийме сервер ([Г3]); обидва необов’язкові (власник 2026-12-19): порожнє не надсилаємо. */
export function giftStartOf(f: GiftFields): GiftStart {
  const clean = (v: string, max: number) => [...v.replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim();
  const signature = clean(f.signature, GIFT_SIGNATURE_MAX);
  const recipientName = clean(f.recipientName, GIFT_NAME_MAX);
  return { ...(recipientName ? { recipientName } : {}), ...(signature ? { signature } : {}) };
}

/** «Чекаємо підтвердження» → підтверджено (час сайту). */
export const PASS_CONFIRM_MS = PENDING_CONFIRM_MS;

export const PASS_FLOW_STORAGE_KEY = 't2f:pass-flow:v1';

/** Що зберігаємо: лише незавершену оплату (і `clientId` її замовлення). */
interface PassPersisted {
  phase: PassPhase;
  mode?: PassMode;
  pendingSince?: Ms;
  clientId?: string;
  orderId?: string;
  checkoutUrl?: string;
  /** Коли (годинник пристрою) почали оплату: незавершена оплата не живе довше `PASS_WAIT_MAX_MS`. */
  startedAt?: number;
}

export interface PassFlowState {
  phase: PassPhase;
  googleFailed: boolean;
  /** Запит старту оплати в дорозі (кнопка «Оформити пас» — «Відкриваємо оплату…» ще до відповіді сервісу). */
  starting: boolean;
  /** Чому не вдалося почати оплату (`startFailed`). */
  startError: 'network' | 'unavailable' | null;
  /** Дві обов’язкові галочки форми (AC-50): вік 18+ і негайне надання. Не зберігаються між перезавантаженнями. */
  consent: { age18: boolean; immediateSupply: boolean };
  /** Версія ціни паса зі знімка `site`, яку бачить форма (кладе форма; без неї оплату не починаємо). */
  priceVersion?: number;
  /** Сервер відповів `price-changed`: знімок перечитано, форма показує нову ціну, повторного старту немає (AC-51). */
  priceChanged: boolean;
  pendingSince?: Ms;
  /** Замовлення цього вікна в спільному процесі оплати (`checkout`, шов E4). */
  clientId?: string;
  /** Id замовлення з `start` (для «Скасувати»). */
  orderId?: string;
  /** Сторінка оплати Creem цього замовлення: «Повернутися до оплати». */
  checkoutUrl?: string;
  /** Коли на цьому пристрої почали оплату (`Date.now()`). */
  startedAt?: number;
  /** Собі, в подарунок (SPEC-26) чи для стрімера (SPEC-27). */
  mode: PassMode;
  gift: GiftFields;
  /** Оплачений подарунок цього вікна (`giftReady`): посилання й сертифікат — `GiftReady`. */
  giftId?: string;
  setMode(mode: PassMode): void;
  /** Звичайний «Купити пас» (не подарунок): форма «Собі». Оплату чи вхід Google, що тривають, не чіпає. */
  startSelf(): void;
  setGift(patch: Partial<GiftFields>): void;
  setConsent(patch: Partial<PassFlowState['consent']>): void;
  setPriceVersion(v: number | undefined): void;
  /** «Продовжити з Google» у картці: лише вхід, з поверненням на сторінку пасу; оплату сам не починає (AC-21b). */
  startGoogle(returnPath?: string): void;
  /** «Оформити пас» того, хто увійшов, і «Спробувати ще». */
  /** `consent` і `priceVersion` дає форма (або `opts`); без обох галочок чи версії ціни оплата не починається. */
  pay(opts?: { consent?: CheckoutConsent; priceVersion?: number; retried?: boolean }): void;
  /** Тестова кнопка «підтвердити» (у `http` — вебхук; у `sim` — `CheckoutSettler` за часом сайту). */
  confirm(): void;
  /** Нове оформлення (вихід з акаунта, «Не ти?», закриття успіху). */
  reset(): void;
  /** «Скасувати» в «Чекаємо підтвердження»: замовлення скасовується на сервері, картка — знову форма (режим лишається). */
  cancel(): Promise<void>;
  /** Після відновлення зі сховища: перерваний перехід на оплату — довести до результату; перерваний Google — до форми. */
  resume(): void;
}

/** Вхід Google, що триває (скасування — «Не ти?», скидання). */
let googleRun: AbortController | null = null;

/** Годинник сайту для `pendingSince` (машина часу тестової збірки) — тепер у спільному процесі оплати. */
export function setPassClock(now: () => Ms): void {
  getService('checkout').dev?.setClock(now);
}

const INITIAL = {
  phase: 'form' as PassPhase,
  googleFailed: false,
  starting: false,
  startError: null,
  consent: { age18: false, immediateSupply: false },
  priceVersion: undefined,
  priceChanged: false,
  pendingSince: undefined,
  clientId: undefined,
  orderId: undefined,
  checkoutUrl: undefined,
  startedAt: undefined,
  mode: 'self' as PassMode,
  gift: { recipientName: '', signature: '' },
  giftId: undefined,
};

/**
 * Мова сторінки, з якої почали оплату (SPEC-25 AC-37): повний сайт і демо — мова збірки; передстартовий сайт — мова
 * сторінки мовного дерева (`setDefaultTimeLocale`). Невідома — не передаємо (сервер візьме `en`, EC-17).
 */
export function siteLocale(prelaunch: boolean = IS_PRELAUNCH_BUILD, buildLocale: string = SITE_LOCALE): { locale?: 'uk' | 'en' | 'es' | 'fr' } {
  const l: string = prelaunch ? defaultTimeLocale() : buildLocale;
  return l === 'uk' || l === 'en' || l === 'es' || l === 'fr' ? { locale: l } : {};
}

/** Що відправити в `start`: згоди й версія ціни від форми (`opts` чи стан); `null` — чогось бракує. */
function startInputs(st: PassFlowState, opts?: { consent?: CheckoutConsent; priceVersion?: number }): { consent: CheckoutConsent; priceVersion: number } | null {
  const priceVersion = opts?.priceVersion ?? st.priceVersion;
  const consent = opts?.consent ?? (st.consent.age18 && st.consent.immediateSupply ? { age18: true as const, immediateSupply: true as const, textVersion: LEGAL_TEXT_VERSIONS.at(-1)! } : null);
  return consent && priceVersion !== undefined ? { consent, priceVersion } : null;
}

/**
 * Скільки живе незавершена оплата на пристрої (правка власника 2026-12-19: повернувся з Creem без оплати — не «чекаємо» вічно).
 * Сервер закриває неоплачене замовлення за 60 хв (`server/src/payments/expire.ts`); тут — із запасом.
 */
export const PASS_WAIT_MAX_MS = 75 * 60_000;

/** Скільки чекаємо повернення від Google з вибраним режимом картки. */
const GOOGLE_RETURN_MAX_MS = 15 * 60_000;

/** Скинути незавершену оплату: знову форма, режим і поля подарунка лишаються. */
const CLEAR_ORDER = { phase: 'form' as PassPhase, pendingSince: undefined, clientId: undefined, orderId: undefined, checkoutUrl: undefined, startedAt: undefined, starting: false };

/** Ціна паса в центах зі знімка `site`; без продукту — `undefined`. */
const passPrice = (data: ReturnType<typeof siteState.getSnapshot>['data']): number | undefined => data?.products.find((p) => p.key === 'pass')?.price.amount;

/**
 * Ціна й версія, з якими працює оплата в цьому режимі: пас для стрімера - з довідника стрімерів, решта - зі знімка `site`
 * (SPEC-27: ключа паса для стрімера у знімку немає).
 */
function priceNow(mode: PassMode): { cents?: number; version?: number } {
  if (mode === 'streamer') {
    const p = currentStreamerProduct();
    return { cents: p?.price.amount, version: p?.priceVersion };
  }
  const data = siteState.getSnapshot().data;
  return { cents: passPrice(data), version: passPriceVersion(data) };
}
const refreshPrice = (mode: PassMode): Promise<void> => (mode === 'streamer' ? refreshDirectory() : siteState.refresh());

const newClientId = () => `pass-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Підписка вікна на свої замовлення (один раз на вкладку). */
let listening: (() => void) | null = null;
function listen(): void {
  if (listening) return;
  listening = getService('checkout').subscribe((o) => {
    const st = usePassStore.getState();
    if (o.clientId !== st.clientId || o.product.kind !== 'pass') return;
    if (o.status === 'pending') usePassStore.setState({ phase: 'pending', pendingSince: o.pendingSince });
    else if (o.status === 'paid') {
      // GA4 `purchase` (раз на замовлення): оплату підтвердили, поки вікно ще відкрите.
      trackPassPurchase(o.id, o.price);
      funnelPaid(o.id);
      // Подарунок (SPEC-26): паса покупцю немає — посилання для друга й сертифікат.
      if (o.gift) usePassStore.setState({ phase: 'giftReady', giftId: o.gift.id, pendingSince: undefined, clientId: undefined });
      else {
        if (isStreamerProduct(o.product)) streamerActivated();
        usePassStore.setState({ phase: 'success', mode: isStreamerProduct(o.product) ? 'streamer' : 'self', pendingSince: undefined, clientId: undefined, checkoutUrl: undefined });
      }
    }
    else if (o.status === 'declined') usePassStore.setState({ phase: 'failed', pendingSince: undefined, clientId: undefined });
    else if (o.status === 'expired') usePassStore.setState({ phase: 'expired', pendingSince: undefined, clientId: undefined });
    else if (o.status === 'cancelled') usePassStore.setState(CLEAR_ORDER);
  });
}

export const usePassStore = create<PassFlowState>()(
  persist((set, get) => {
  // Оплата — один процес для пасу й тосту (`checkout`): старт тут, результат (пас на акаунт, вхід гостя в пошту з оплати)
  // видає «сервер» (`lib/api/sim/checkout`), вікно лише стежить за своїм замовленням (`listen`).

  return {
    ...INITIAL,
    // У паса для стрімера своя ціна: версію покладе форма нового режиму.
    setMode: (mode) => set((st) => ({ mode, ...(st.mode !== mode && (mode === 'streamer' || st.mode === 'streamer') ? { priceVersion: undefined, priceChanged: false } : {}) })),
    startSelf: () => {
      const { mode, phase } = get();
      if (mode === 'self' || phase === 'google' || phase === 'opening' || phase === 'pending') return;
      // Версію ціни паса кладе форма раз; у паса для стрімера вона своя.
      set((st) => ({ ...INITIAL, priceVersion: mode === 'streamer' ? undefined : st.priceVersion }));
    },
    setGift: (patch) => set((st) => ({ gift: { ...st.gift, ...patch } })),
    setConsent: (patch) => set((st) => ({ consent: { ...st.consent, ...patch } })),
    setPriceVersion: (v) => set({ priceVersion: v }),
    startGoogle: (returnPath) => {
      // Покупець відкрив подарунок з листа (`/pass/?gift=<id>`) і підтверджує пошту: після входу — назад до подарунка.
      const giftId = get().phase === 'giftReady' ? get().giftId : undefined;
      const back = giftId ? ('giftReady' as const) : ('form' as const);
      if (giftId && !returnPath) returnPath = `${passReturnPath()}?gift=${encodeURIComponent(giftId)}`;
      set({ phase: 'google', googleFailed: false, giftId });
      // Вхід Google — через сервіс входу (шов, залишки E5); «скасовано» з тестової панелі читає адаптер. Повернення — на цю ж сторінку пасу.
      googleRun?.abort();
      const run = new AbortController();
      googleRun = run;
      void authActions.google({ returnPath: returnPath ?? passReturnPath(), signal: run.signal }).then((res) => {
        if (run.signal.aborted || get().phase !== 'google') return;
        googleRun = null;
        if (!res.ok) {
          set({ phase: back, googleFailed: true });
          return;
        }
        if (res.value.kind === 'redirect') {
          window.location.assign(res.value.url);
          return;
        }
        // Увійшли: сесія вже в сервісі входу — картка сама покаже форму того, хто увійшов (або «Пас уже є»), чи подарунок.
        set({ phase: back });
      });
    },
    pay: (opts) => {
      if (get().phase === 'opening' || get().clientId) return;
      const retried = opts?.retried === true;
      const inputs = startInputs(get(), opts);
      if (!inputs) return;
      const mode = get().mode;
      const gift = mode === 'gift' ? giftStartOf(get().gift) : undefined;
      const streamer = mode === 'streamer';
      const cents = priceNow(mode).cents;
      const value = streamer && cents !== undefined ? cents / 100 : PASS_VALUE;
      const clientId = newClientId();
      set({ phase: 'opening', clientId, orderId: undefined, checkoutUrl: undefined, startedAt: Date.now(), starting: true, startError: null, priceChanged: false });
      listen();
      // Meta InitiateCheckout (only when the pixel is loaded, i.e. marketing consent); event id = this checkout's client id.
      trackMetaInitiateCheckout(clientId, value, PASS_CURRENCY, gift !== undefined);
      // Лічильник воронки: старт оплати; мітка вкладки їде в `returnPath` і повертається з Creem (`lib/analytics/funnel`).
      funnelStep('checkout');
      void getService('checkout')
        .start({
          product: streamer ? STREAMER_PRODUCT : { kind: 'pass' },
          returnPath: withFunnelMark(passReturnPath()),
          clientId,
          priceVersion: inputs.priceVersion,
          consent: inputs.consent,
          ...(gift ? { gift } : {}),
          ...siteLocale(),
          // Marketing consent + Meta browser ids for the server-side Purchase (Conversions API); absent without consent.
          ...marketingStartFields(useGuestStore.getState().consent),
        })
        .then((res) => {
          if (get().clientId !== clientId) return;
          set({ starting: false });
          if (res.ok) {
            set({ orderId: res.value.order.id, ...(isPayPageUrl(res.value.checkoutUrl) ? { checkoutUrl: res.value.checkoutUrl } : {}) });
            // Подія замовлення могла вже змінити фазу («чекаємо», «оплачено») — тоді не повертаємо «переходимо».
            if (get().phase === 'form' && res.value.order.status === 'open') set({ phase: 'opening' });
            // Сторінка оплати провайдера (Creem): переходимо на видану адресу; імітація дає не-адресу (`#sim-checkout`) — лишаємось.
            if (isPayPageUrl(res.value.checkoutUrl)) {
              const url = res.value.checkoutUrl;
              // GA4 `begin_checkout` — перед переходом на Creem (чекаємо відправки, не довше 0,7 с).
              void trackEventBeforeLeave('begin_checkout', {
                currency: PASS_CURRENCY,
                value,
                items: [{ ...PASS_ITEM, price: value, quantity: 1 }],
              }).then(() => window.location.assign(url));
            }
            return;
          }
          // Сесія скінчилась між входом і оплатою (AC-24): назад до кроків входу в картці, без помилки оплати.
          if (res.error.reason === 'sign-in-required') {
            set({ phase: 'form', clientId: undefined });
            void authSession.refresh();
          }
          // Ціна змінилась (AC-51): замовлення немає — перечитуємо знімок, форма показує нову ціну; нового старту сам не робимо.
          else if (res.error.reason === 'price-changed') {
            // Передстартовий сайт спершу знає лише версію ціни зі збірки (1), а на сервері вона може бути новіша: тоді перший
            // клік «Оплатити» мовчки вертав форму (власник 2026-12-19). Сума та сама, що бачила людина, — повторюємо раз самі;
            // інша сума — форма з «ціну оновлено», без нового старту (AC-51).
            const seen = cents;
            set({ clientId: undefined });
            void refreshPrice(mode).then(() => {
              const { cents: fresh, version } = priceNow(mode);
              const samePrice = seen !== undefined && fresh === seen;
              if (!retried && samePrice && version !== undefined && version !== inputs.priceVersion && get().phase === 'opening' && !get().clientId) {
                set({ phase: 'form', priceVersion: version });
                get().pay({ ...opts, priceVersion: version, retried: true });
                return;
              }
              set({ phase: get().phase === 'opening' ? 'form' : get().phase, priceChanged: true, priceVersion: version, starting: false });
            });
          }
          // Пас для стрімера на цьому акаунті вже є (оформили в іншій вкладці) - картка покаже його.
          else if (streamer && res.error.reason === 'pass-owned') {
            set({ phase: 'form', clientId: undefined });
            streamerActivated();
          }
          else set({ phase: 'startFailed', startError: res.error.code === 'unavailable' ? 'unavailable' : 'network', clientId: undefined });
        });
    },
    confirm: () => {
      const { phase, clientId } = get();
      if (phase === 'pending' && clientId) getService('checkout').dev?.confirm(clientId);
    },
    reset: () => {
      googleRun?.abort();
      googleRun = null;
      set({ ...INITIAL });
    },
    cancel: async () => {
      const { clientId, orderId } = get();
      // Картка вертається одразу; замовлення скасовуємо на сервері (не знайшли — його закриє сервер за годину).
      set(CLEAR_ORDER);
      if (!clientId) return;
      const svc = getService('checkout');
      let id = orderId;
      if (!id) {
        const open = await svc.open();
        id = open.ok ? open.value.find((o) => o.clientId === clientId)?.id : undefined;
      }
      if (id) await svc.cancel(id);
    },
    resume: () => {
      const { phase, clientId } = get();
      if (phase === 'google') set({ phase: 'form' });
      // Режим, з яким повернулись від Google, уже в пам’яті: запис стираємо, щоб він не дістався наступному відкриттю.
      else if (phase === 'form') set({});
      if ((phase !== 'opening' && phase !== 'pending') || !clientId) return;
      // Оплата, якої не завершили за `PASS_WAIT_MAX_MS` (пішли з Creem без оплати), — знову форма, а не вічне «чекаємо».
      const startedAt = get().startedAt;
      if (startedAt === undefined || Date.now() - startedAt > PASS_WAIT_MAX_MS) {
        set({ ...CLEAR_ORDER, mode: 'self' });
        return;
      }
      listen();
      // Замовлення немає (сховище оплат стерто) — до форми, а не вічне «переходимо на оплату».
      void getService('checkout')
        .open()
        .then((res) => {
          if (res.ok && !res.value.some((o) => o.clientId === clientId) && get().clientId === clientId) set(CLEAR_ORDER);
        });
    },
  };
  }, {
    name: PASS_FLOW_STORAGE_KEY,
    version: 1,
    storage: safeJsonStorage<PassPersisted>('local'),
    skipHydration: true,
    partialize: (s): PassPersisted =>
      // Режим «У подарунок» чи «Для стрімера» переживає лише вхід Google (повний перехід сторінки); поля подарунка — ні. Збережений
      // назавжди, він відкривав форму подарунка кожним наступним «Купити пас» (власник 2026-12-27).
      s.phase === 'opening' || s.phase === 'pending'
        ? { phase: s.phase, mode: s.mode, pendingSince: s.pendingSince, clientId: s.clientId, orderId: s.orderId, checkoutUrl: s.checkoutUrl, startedAt: s.startedAt }
        : s.phase === 'google' && s.mode !== 'self'
          ? { phase: 'form', mode: s.mode, startedAt: Date.now() }
          : { phase: 'form' },
    merge: (persisted, current) => {
      const p = (persisted ?? {}) as Partial<PassPersisted>;
      if (p.phase !== 'opening' && p.phase !== 'pending') {
        const fromGoogle = typeof p.startedAt === 'number' && Math.abs(Date.now() - p.startedAt) < GOOGLE_RETURN_MAX_MS;
        return fromGoogle && current.phase === 'form' ? { ...current, mode: savedMode(p.mode) } : current;
      }
      // Оплата вже йде в іншій вкладці чи до перезавантаження цієї — не перебиваємо поточне оформлення.
      if (current.phase !== 'form') return current;
      return {
        ...current,
        phase: p.phase,
        mode: savedMode(p.mode),
        pendingSince: typeof p.pendingSince === 'number' ? p.pendingSince : undefined,
        clientId: typeof p.clientId === 'string' ? p.clientId : undefined,
        orderId: typeof p.orderId === 'string' ? p.orderId : undefined,
        checkoutUrl: typeof p.checkoutUrl === 'string' && isPayPageUrl(p.checkoutUrl) ? p.checkoutUrl : undefined,
        startedAt: typeof p.startedAt === 'number' ? p.startedAt : undefined,
      };
    },
  }),
);

/** Відновити незавершену оплату пасу зі сховища (раз після монтування, `PassPaymentWatcher`). */
export async function resumePassFlow(): Promise<void> {
  await usePassStore.persist.rehydrate();
  usePassStore.getState().resume();
}

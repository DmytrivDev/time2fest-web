/**
 * Власні події GA4 (рішення власника 2026-12-11): тонка обгортка над `window.gtag`, який ставить тег Google
 * (`lib/prelaunch/googleTag.ts`) лише на time2fest.com. Деінде (локально, демо, тести) `gtag` немає — нічого не робимо.
 * Згоду окремо не перевіряємо: Consent Mode v2 сам вирішує, що піде в Google. Жодних особистих даних у параметрах
 * (пошта, ім’я, нік) — лише назви кнопок, країни, пояси, мови й номер замовлення.
 */

export type GaParams = Record<string, string | number | boolean | readonly Record<string, string | number>[] | undefined>;

type Gtag = (command: 'event', name: string, params?: Record<string, unknown>) => void;

function gtagFn(): Gtag | null {
  if (typeof window === 'undefined') return null;
  const g = (window as unknown as { gtag?: unknown }).gtag;
  return typeof g === 'function' ? (g as Gtag) : null;
}

function clean(params: GaParams): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') out[k] = v;
  return out;
}

/** Надіслати подію; без `gtag` — нічого. Помилки тегу не ламають сайт. */
export function trackEvent(name: string, params: GaParams = {}): void {
  const g = gtagFn();
  if (!g) return;
  try {
    g('event', name, clean(params));
  } catch {
    /* тег зламався — сайт працює далі */
  }
}

/**
 * Подія перед переходом на іншу сторінку (оплата Creem): чекаємо `event_callback`, але не довше `timeoutMs`.
 * Без `gtag` — одразу.
 */
export function trackEventBeforeLeave(name: string, params: GaParams = {}, timeoutMs = 700): Promise<void> {
  const g = gtagFn();
  if (!g) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    setTimeout(finish, timeoutMs);
    try {
      g('event', name, { ...clean(params), event_callback: finish, event_timeout: timeoutMs });
    } catch {
      finish();
    }
  });
}

/** Новорічний пас — товар для подій електронної торгівлі GA4. */
export const PASS_ITEM = { item_id: 'new-year-pass', item_name: 'New Year Pass' } as const;
export const PASS_VALUE = 7;
export const PASS_CURRENCY = 'USD';

const PURCHASE_KEY = 't2f:ga-purchase:';

/** Конверсія «Покупка — Новорічний пас» у Google Ads (ідентифікатор і мітка не секрет — вони у коді сторінки). */
export const ADS_PURCHASE_SEND_TO = 'AW-18629396059/6BHfCInZssodENuMmLNF';

/**
 * `purchase` за оплачене замовлення паса — один раз на замовлення (сторінку повернення перезавантажили, замовлення
 * прийшло і з повернення, і з каналу вікна — друга подія не йде). `transaction_id` — номер замовлення сервера.
 */
export function trackPassPurchase(orderId: string, price?: { amount: number; currency: string }): void {
  if (!orderId || !gtagFn()) return;
  try {
    if (window.localStorage.getItem(PURCHASE_KEY + orderId)) return;
    window.localStorage.setItem(PURCHASE_KEY + orderId, '1');
  } catch {
    /* без сховища — подія все одно піде; дублікати GA4 відсіює за transaction_id */
  }
  // `amount` сервера — центи.
  const value = price && price.amount > 0 ? price.amount / 100 : PASS_VALUE;
  trackEvent('purchase', {
    transaction_id: orderId,
    value,
    currency: price?.currency ?? PASS_CURRENCY,
    items: [{ ...PASS_ITEM, price: value, quantity: 1 }],
  });
  // Та сама покупка — конверсією в Google Ads (тег Google Ads стоїть у контейнері GTM; згоду вирішує Consent Mode).
  trackEvent('conversion', { send_to: ADS_PURCHASE_SEND_TO, value, currency: price?.currency ?? PASS_CURRENCY, transaction_id: orderId });
}

/**
 * Де на сторінці натиснули: найближчий `data-ga-location`, далі `data-block`, `data-window`, далі шапка/підвал/меню;
 * плюс сторінка без мови (`home`, `pass`, `country` …).
 */
export function clickLocation(el: Element | null, pathname: string = typeof window === 'undefined' ? '/' : window.location.pathname): string {
  const seg = pathname.split('/').filter(Boolean);
  if (seg[0] && /^(uk|es|fr|en)$/.test(seg[0])) seg.shift();
  const page = seg[0] ?? 'home';
  const marked = el?.closest('[data-ga-location],[data-block],[data-window],[data-country-actions],header,footer,nav,aside');
  let block = '';
  if (marked) {
    block =
      marked.getAttribute('data-ga-location') ??
      marked.getAttribute('data-block') ??
      marked.getAttribute('data-window') ??
      (marked.hasAttribute('data-country-actions') ? 'country-actions' : marked.tagName.toLowerCase());
  }
  return block ? `${page}:${block}` : page;
}

/** Мова сайту з адреси (`/uk/…` → `uk`, без префікса — `en`). */
export function pathLocale(pathname: string): string {
  const first = pathname.split('/').filter(Boolean)[0];
  return first && /^(uk|es|fr)$/.test(first) ? first : 'en';
}

/** Зміна мови сайту (перемикач, меню, підвал, підказка «Читати українською?», кабінет). */
export function trackLanguageSwitch(to: string, source: string, from: string = typeof window === 'undefined' ? 'en' : pathLocale(window.location.pathname)): void {
  if (from === to) return;
  trackEvent('language_switch', { from, to, location: source });
}

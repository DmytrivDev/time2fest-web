/**
 * Знеособлений лічильник воронки реклами (передстартовий сайт, 2026-12-22). Рахує всіх, незалежно від згоди на cookies:
 * сайт нічого не пише на пристрій (ні cookies, ні localStorage/sessionStorage), а на край іде лише
 * `кампанія + оголошення + крок`. Край (`workers/edge/src/funnel.ts`; і передстарт, і повний сайт) додає +1 у Workers Analytics Engine без IP,
 * user agent чи ідентифікаторів; звіт — `dashboard/tools/funnel.mjs`.
 *
 * Мітка (`utm_campaign` + `utm_content`) живе лише в пам'яті вкладки: між сторінками без перезавантаження вона
 * лишається; після повного переходу — губиться, і кроки рахуються «без мітки» (`-`). Через вихід на Google і Creem мітку
 * несе параметр `fm=<кампанія>.<оголошення>` у `returnPath` (`withFunnelMark`): сервер повертає людину на цю адресу.
 *
 * Кроки: `entry` (вхід з UTM; лише після 2 с видимої вкладки — відсіює перевірки посилань і сеанси 0–1 с), `perks`
 * (блок «Що дає пас» на екрані), `cta` (будь-яка кнопка паса), `signin` (код на пошту чи Google), `checkout` (старт
 * оплати Creem), `paid` (оплату підтверджено). Кожен крок — раз на вкладку для однієї мітки.
 */
import { IS_DEMO_BUILD } from '@/lib/env';

/** Передстарт і повний сайт (time2fest.com, 2026-12-22: власник погодив лічильник для домену); демо — ні. */
const FUNNEL_ENABLED = !IS_DEMO_BUILD;

export type FunnelStep = 'entry' | 'perks' | 'cta' | 'signin' | 'checkout' | 'paid';
export const FUNNEL_STEPS: readonly FunnelStep[] = ['entry', 'perks', 'cta', 'signin', 'checkout', 'paid'];

/** Кроки ігор (рішення власника 28.12.2026): `play` - перша гра у вкладці, `play-<гра>` - кожен натиск «Почати». */
export type PlayStep = 'play' | `play-${'scene' | 'order' | 'temperature' | 'weather'}`;

/** Завершене «Поділитись» (сторінка «Статистика» власника, 2026-12-30): маршрутом, пасом (паспортом зі штампами), іншим. */
export type ShareStep = 'share-route' | 'share-pass' | 'share-other';

export const FUNNEL_ENDPOINT = '/api/step';
/** Параметр адреси, що несе мітку через Google і Creem. */
export const FUNNEL_PARAM = 'fm';
/** Скільки видимого часу вкладки до кроку `entry`. */
export const ENTRY_VISIBLE_MS = 2000;

const VALUE = /^[A-Za-z0-9_-]{1,48}$/;

/** Значення utm, яке можна рахувати (латиниця, цифри, `_`, `-`, до 48 символів); інше — `null`. */
export function cleanUtm(v: string | null | undefined): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return VALUE.test(s) ? s : null;
}

export interface FunnelMark {
  campaign: string;
  content: string;
}

/**
 * Мітка з адреси сторінки: `utm_campaign` (+ `utm_content`, без нього — `-`) — `fromAd: true`; інакше `fm=` з
 * повернення після Google чи Creem — `fromAd: false`. Нічого — `null`.
 */
export function markFromSearch(search: string): { mark: FunnelMark; fromAd: boolean } | null {
  const q = new URLSearchParams(search);
  const campaign = cleanUtm(q.get('utm_campaign'));
  if (campaign) return { mark: { campaign, content: cleanUtm(q.get('utm_content')) ?? '-' }, fromAd: true };
  const fm = q.get(FUNNEL_PARAM);
  if (fm) {
    const [c, a, extra] = fm.split('.');
    const campaign2 = cleanUtm(c);
    const content2 = a === '-' ? '-' : cleanUtm(a);
    if (campaign2 && content2 && extra === undefined) return { mark: { campaign: campaign2, content: content2 }, fromAd: false };
  }
  return null;
}

/** Тіло запиту на край: `c=…&a=…&s=…` (text/plain, без префлайту). */
export function funnelBody(mark: FunnelMark | null, step: FunnelStep | PlayStep | ShareStep): string {
  const p = new URLSearchParams({ c: mark?.campaign ?? '-', a: mark?.content ?? '-', s: step });
  return p.toString();
}

type Send = (body: string) => void;

function defaultSend(body: string): void {
  if (typeof fetch !== 'function') return;
  try {
    void fetch(FUNNEL_ENDPOINT, {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'text/plain' },
      keepalive: true,
      credentials: 'omit',
      cache: 'no-store',
    }).catch(() => undefined);
  } catch {
    /* лічильник не ламає сайт */
  }
}

interface State {
  mark: FunnelMark | null;
  /** Мітка прийшла з оголошення на цій сторінці, а `entry` ще не пішов. */
  entryPending: boolean;
  sent: Set<string>;
  paidOrders: Set<string>;
  send: Send;
  enabled: boolean;
}

function automated(): boolean {
  return typeof navigator !== 'undefined' && (navigator as { webdriver?: boolean }).webdriver === true;
}

const state: State = {
  mark: null,
  entryPending: false,
  sent: new Set(),
  paidOrders: new Set(),
  send: defaultSend,
  enabled: FUNNEL_ENABLED,
};

/** Для тестів: власна відправка, увімкнення поза передстартовою збіркою, скидання пам'яті. */
export function resetFunnelForTest(opts: { send?: Send; enabled?: boolean } = {}): void {
  state.mark = null;
  state.entryPending = false;
  state.sent = new Set();
  state.paidOrders = new Set();
  state.send = opts.send ?? defaultSend;
  state.enabled = opts.enabled ?? FUNNEL_ENABLED;
}

export function funnelMark(): FunnelMark | null {
  return state.mark;
}

function emit(step: FunnelStep | PlayStep): void {
  if (!state.enabled || automated()) return;
  const key = `${state.mark?.campaign ?? '-'}.${state.mark?.content ?? '-'}.${step}`;
  if (state.sent.has(key)) return;
  state.sent.add(key);
  state.send(funnelBody(state.mark, step));
}

/**
 * Прочитати мітку з адреси сторінки (на кожному завантаженні). Нова мітка з оголошення замінює стару; `entry` для неї
 * чекає `funnelEntryVisible()`.
 */
export function funnelReadUrl(search: string): void {
  const found = markFromSearch(search);
  if (!found) return;
  state.mark = found.mark;
  state.entryPending = found.fromAd;
}

/** Вкладка була видимою `ENTRY_VISIBLE_MS`: крок `entry`, якщо мітка з оголошення. */
export function funnelEntryVisible(): void {
  if (!state.entryPending) return;
  state.entryPending = false;
  emit('entry');
}

/** Крок воронки. Людина діє раніше за 2 с — `entry` іде першим (дія — не бот). */
export function funnelStep(step: Exclude<FunnelStep, 'entry' | 'paid'>): void {
  funnelEntryVisible();
  emit(step);
}

/** Гру почато: `play` - раз на вкладку, `play-<гра>` - щоразу. */
export function funnelPlay(game: 'scene' | 'order' | 'temperature' | 'weather'): void {
  funnelEntryVisible();
  emit('play');
  state.sent.delete(`${state.mark?.campaign ?? '-'}.${state.mark?.content ?? '-'}.play-${game}`);
  emit(`play-${game}`);
}

/** Людина поділилась: щоразу, без мітки реклами. Невідомий крок старий край мовчки відкидає. */
export function funnelShare(contentType: string): void {
  if (!state.enabled || automated()) return;
  const step: ShareStep = contentType === 'route' ? 'share-route' : /passport|my-new-years/.test(contentType) ? 'share-pass' : 'share-other';
  state.send(funnelBody(null, step));
}

/** Оплату замовлення підтверджено — раз на замовлення у вкладці. */
export function funnelPaid(orderId: string): void {
  if (!orderId || state.paidOrders.has(orderId)) return;
  state.paidOrders.add(orderId);
  // Один крок на мітку — але два різні оплачені замовлення в одній вкладці рахуються обидва.
  state.sent.delete(`${state.mark?.campaign ?? '-'}.${state.mark?.content ?? '-'}.paid`);
  emit('paid');
}

/** `path` з міткою вкладки (`fm=`), щоб вона пережила вихід на Google чи Creem; без мітки — без змін. */
export function withFunnelMark(path: string): string {
  const m = state.mark;
  if (!m || !state.enabled) return path;
  const hashAt = path.indexOf('#');
  const base = hashAt === -1 ? path : path.slice(0, hashAt);
  const hash = hashAt === -1 ? '' : path.slice(hashAt);
  const url = new URL(base, 'http://t2f.invalid');
  url.searchParams.set(FUNNEL_PARAM, `${m.campaign}.${m.content}`);
  return `${url.pathname}${url.search}${hash}`;
}

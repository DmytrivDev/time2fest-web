/**
 * Адреси й можливості картки оформлення пасу (`components/pass/PassBuy`): повний сайт — його сторінки; передстартова збірка
 * підміняє модуль (`resolveAlias` у `next.config.ts` → `lib/prelaunch/noApi/passBuyLinks.ts`): сторінки мовного дерева,
 * без входу, кабінету й допомоги.
 */
import { withBasePath } from '@/lib/i18n/basePath';

export interface PassBuyLinks {
  home: string;
  pass: string;
  /** Умови (згода при оплаті). */
  terms: string;
  /** Оплата й повернення. */
  refunds: string;
  /** `null` — сторінки немає в цій збірці, посилання не показуємо. */
  help: string | null;
  passport: string | null;
}

/** Є вхід (Google, код на пошту, «Вже маєш акаунт?»). Передстартовий сайт входу не має — покупка гостем. */
export const PASS_SIGN_IN = true;

const FULL: PassBuyLinks = { home: '/', pass: '/pass/', terms: '/terms/', refunds: '/refunds/', help: '/help/', passport: '/passport/' };

export function usePassBuyLinks(): PassBuyLinks {
  return FULL;
}

/**
 * Куди повернути людину після оплати чи входу Google (`returnPath`): сторінка пасу тією ж мовою — шлях документа з
 * префіксом мови збірки (`/es/pass/`, SPEC-25 AC-41); сервер повертає саме туди (`success_url`, Google).
 */
export function passReturnPath(): string {
  return withBasePath(FULL.pass);
}

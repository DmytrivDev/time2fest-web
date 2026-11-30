/**
 * Адреси й можливості картки оформлення пасу (`components/pass/PassBuy`): повний сайт — його сторінки; передстартова збірка
 * підміняє модуль (`resolveAlias` у `next.config.ts` → `lib/prelaunch/noApi/passBuyLinks.ts`): сторінки мовного дерева,
 * без входу, кабінету й допомоги.
 */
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

const FULL: PassBuyLinks = { home: '/', pass: '/pass/', terms: '/rules/', refunds: '/payments/', help: '/help/', passport: '/passport/' };

export function usePassBuyLinks(): PassBuyLinks {
  return FULL;
}

/** Куди повернути людину після оплати (`returnPath` старту): сторінка пасу. */
export function passReturnPath(): string {
  return FULL.pass;
}

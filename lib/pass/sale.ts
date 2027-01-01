/**
 * Чи продається Новорічний пас. `NEXT_PUBLIC_PASS_SALES` ставить збірка для time2fest.com (`scripts/site/build.mjs`,
 * `scripts/prelaunch/build.mjs --index`); новий сезон - прибрати його там.
 * - `off` - продаж закрито: кнопки неактивні, картка оформлення - ціна й неактивна кнопка;
 * - `after` - після свята (рішення власника 2027-01-01): пас можна оформити до `PASS_SALE_UNTIL`, але шапка, картки й
 *   кнопки функцій самого свята (графік, чат) його не пропонують - лише блок «Ми разом зустріли», паспорт, ціни й /pass/;
 * - порожньо - звичайний продаж.
 * Оплату на сервері закривають `T2F_PASS_SALE_END` (та сама дата) і перемикач `payments`.
 */
const SALES = process.env.NEXT_PUBLIC_PASS_SALES;
export const PASS_ON_SALE = SALES !== 'off';
/** Продаж після свята: пропонуємо лише шлях і картку. */
export const PASS_AFTER = SALES === 'after';

/**
 * Картка-подарунок і плакат для друку сховані: власник відхилив вигляд (2027-01-01), дизайн переробляє
 * сесія виробництва. Разом із новим дизайном повернути `true` і згадки плаката в текстах (`8a8f3f6a`).
 */
export const KEEPSAKES_READY: boolean = false;
/** Реклама паса й кнопки функцій свята. */
export const PASS_PROMOTED = PASS_ON_SALE && !PASS_AFTER;
/** Кінець продажу після свята: 14 січня включно, UTC. */
export const PASS_SALE_UNTIL = Date.parse('2027-01-15T00:00:00Z');
export const saleOpenAt = (now: number): boolean => PASS_ON_SALE && (!PASS_AFTER || now < PASS_SALE_UNTIL);

/** Вигляд неактивної кнопки там, де в її стилів свого немає. */
export const SALE_OFF_STYLE = { background: 'transparent', border: '1px solid var(--color-border)', color: 'var(--color-text-muted)', cursor: 'not-allowed', boxShadow: 'none' } as const;

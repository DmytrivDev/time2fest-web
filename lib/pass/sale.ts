/**
 * Чи продається Новорічний пас (рішення власника 2027-01-01: після свята - ні). `NEXT_PUBLIC_PASS_SALES=off` ставить збірка
 * для time2fest.com (`scripts/site/build.mjs`, `scripts/prelaunch/build.mjs --index`); новий сезон - прибрати його там.
 * Продаж закрито: кнопки покупки неактивні, картка оформлення - ціна й неактивна кнопка, реклами паса й кнопки в шапці немає.
 * Куплені паси, сертифікати й вхід працюють. Саму оплату зупиняє перемикач `payments` на сервері.
 */
export const PASS_ON_SALE = process.env.NEXT_PUBLIC_PASS_SALES !== 'off';

/** Вигляд неактивної кнопки там, де в її стилів свого немає. */
export const SALE_OFF_STYLE = { background: 'transparent', border: '1px solid var(--color-border)', color: 'var(--color-text-muted)', cursor: 'not-allowed', boxShadow: 'none' } as const;

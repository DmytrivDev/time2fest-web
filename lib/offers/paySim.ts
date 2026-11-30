/**
 * Імітована оплата Creem: спільні таймінги для пасу (`stores/pass`) і тосту (`stores/toast`).
 * Раніше жили в `lib/firstrow/pay.ts`; «Перший ряд» прибрано (рішення власника 2026-11-12).
 */

/** «Чекаємо підтвердження оплати» в імітації: після стількох мс (часу сайту) — підтверджено. */
export const PENDING_CONFIRM_MS = 30_000;
/** Імітований перехід на Creem і назад (реальний час, мс). */
export const PAY_ROUNDTRIP_MS = 900;
/** Імітація: скільки триває оплата тосту (до результату), понад перехід. */
export const TOAST_PAY_MS = 3_000;
/** Імітація: версія ціни паса, яку «знає сервер» (збігається з `priceVersion` знімка `site`); інша в `start` — `price-changed`. */
export const SIM_PASS_PRICE_VERSION = 1;
/** Імітація: ціна паса в замовленні, центи USD. */
export const SIM_PASS_PRICE_CENTS = 700;

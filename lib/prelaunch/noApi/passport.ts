/**
 * Передстартова збірка: штампів немає. Модуль стоїть на місці `@/lib/api/hooks/passport` (`resolveAlias` у
 * `next.config.ts`): порожній паспорт для мапи, кабінету й «Мого графіка» без адаптера паспорта.
 */
const NO_STAMPS: readonly never[] = [];

export function useStamps(): readonly never[] {
  return NO_STAMPS;
}

/** Штампи поза React (правила пропозицій). */
export function currentStamps(): readonly never[] {
  return NO_STAMPS;
}

/** Скидання пристрою: позначок штампів немає. */
export function resetStampClaims(): void {}

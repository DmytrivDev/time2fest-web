/* eslint-disable @typescript-eslint/no-unused-vars -- заглушки повторюють підписи справжніх хуків (виклики передають аргументи). */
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

/** Непідтверджених штампів немає («Мій паспорт», пакет 3). */
export function useUnconfirmedStamps(): readonly string[] {
  return NO_STAMPS;
}

export function useHasStamp(_eventId: string | null | undefined): boolean {
  return false;
}

export function useStampOf(_eventId: string | null | undefined): undefined {
  return undefined;
}

/** Присутності для штампа до 31 грудня немає — нічого не реєструємо (режим вечірки). */
export function usePresence(_surface: unknown): void {}

export function onStampGranted(_cb: unknown): () => void {
  return () => undefined;
}

export function useStampGranted(_onGranted: unknown): void {}

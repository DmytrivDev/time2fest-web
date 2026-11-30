/**
 * Передстартова збірка: вікон оформлення немає (картка пасу стоїть на сторінці `/pass/`). Модуль стоїть на місці
 * `@/components/pass/PassWindow` (`resolveAlias` у `next.config.ts`): блоки входу не тягнуть у пакет відтворювач ефіру.
 */
export const PASS_HREF = '/pass/';

export function useGetPass(): () => void {
  return () => undefined;
}

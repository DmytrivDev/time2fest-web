/** Передстартова збірка: вікна входу немає (`@/components/auth/AuthWindow` підмінено; `resolveAlias` у `next.config.ts`). */
export function useOpenAuthWindow(): () => void {
  return () => undefined;
}

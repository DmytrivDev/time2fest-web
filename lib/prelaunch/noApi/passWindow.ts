'use client';

/**
 * Передстартова збірка: вікон оформлення немає — картка пасу стоїть на сторінці «Новорічний пас» мовою сторінки. Модуль
 * стоїть на місці `@/components/pass/PassWindow` (`resolveAlias` у `next.config.ts`): блоки входу й кабінету не тягнуть
 * у пакет відтворювач ефіру; «Оформити пас» / «Детальніше» ведуть на сторінку паса.
 */
import { useRouter } from 'next/navigation';
import { useCallback, type MouseEvent } from 'react';
import { useSitePath } from '@/lib/auth/paths';

export const PASS_HREF = '/pass/';

/** Перехід на сторінку паса мовою сторінки. */
export function useOpenPassWindow(): () => void {
  const router = useRouter();
  const path = useSitePath();
  return useCallback(() => router.push(path('pass')), [router, path]);
}

export function usePassDetails(): () => void {
  return useOpenPassWindow();
}

/** «Оформити пас»: подія посилання — без переходу за його адресою (вона без мови), далі сторінка паса мовою. */
export function useGetPass(): (e?: MouseEvent) => void {
  const open = useOpenPassWindow();
  return useCallback(
    (e?: MouseEvent) => {
      e?.preventDefault();
      open();
    },
    [open],
  );
}

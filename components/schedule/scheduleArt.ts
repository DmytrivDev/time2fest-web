'use client';

/**
 * Картинка картки країни «Мого графіка» без трансляції (передстартовий сайт, пакет 4.14): справжня сцена країни з
 * наборів. Сховище модуля, а не контекст: картки рендерять і вікна поясу/заміни, що живуть у менеджері вікон поза
 * деревом сторінки. Немає картинки — як було (заглушка зі значком). Іде трансляція — мініатюра трансляції, як і досі.
 */
import { useSyncExternalStore, type ReactNode } from 'react';
import type { ScheduleCountry } from '@/lib/schedule/scheduleCountry';

export type ScheduleArt = (c: ScheduleCountry) => ReactNode;

let current: ScheduleArt | null = null;
const listeners = new Set<() => void>();

/** Поставити картинку карток (сторінка «Мій графік» передстартової збірки); повертає зняття. */
export function setScheduleArt(art: ScheduleArt | null): () => void {
  current = art;
  listeners.forEach((l) => l());
  return () => {
    if (current !== art) return;
    current = null;
    listeners.forEach((l) => l());
  };
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function useScheduleArt(): ScheduleArt | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}

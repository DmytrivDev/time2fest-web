'use client';

/**
 * Мапа поясів «до свята» (головна `/before`, рішення власника 2026-11-17): та сама мапа, масштаб і вікна поясу й країни,
 * але без трансляцій, кімнат, штампів і графіка. Вікно поясу — час і країни поясу; вікно країни — час, пояси країни,
 * традиції й «Сторінка країни» лише для країн з описом, «Додати в календар» — у календар за платформою
 * (`lib/prefest/addToCalendar`).
 * `ZoneMap` ставить цей контекст, коли отримує проп `prefest`; без нього все як на живій мапі.
 */
import { createContext, useContext } from 'react';
import type { MapCountry, MapZone } from '@/lib/map/model';

export interface MapPrefest {
  /** «Додати в календар» у вікні країни (без обробника кнопки немає); `anchor` — кнопка (біля неї меню на вибір). */
  onCountryCalendar?: (zone: MapZone, country: MapCountry, anchor: HTMLElement) => void;
  /**
   * Передстартовий сайт: плашка «Де дивитися» у вікні країни — типи очікуваних трансляцій у поясі (порожньо — нейтральне
   * «Трансляція очікується»). Без функції плашки немає (головна `/before`).
   */
  expectedKinds?: (iso: string, zoneId: string) => readonly ExpectedKind[];
  /** Передстартовий сайт: сторінка є в кожної країни — посилання на неї й без розповіді. */
  linkAllPages?: boolean;
  /**
   * Передстартовий сайт (пакет 5.9): у вікні країни — плашка «Кімната країни», як на Vercel (штамп, «Перейти до кімнати
   * країни», «Додати в графік»), замість кнопок «Сторінка країни» / «Додати в календар».
   */
  room?: boolean;
  /** «Додати в графік» плашки «Кімната країни» (з пасом — графік, без пасу — вікно паса); без нього кнопки немає. */
  onToggleSchedule?: (eventId: string, next: boolean) => void;
}

/** Тип очікуваної трансляції (дослідження `expected-streams`). */
export type ExpectedKind = 'celebration' | 'tv' | 'webcam' | 'address' | 'countdown';

export const MapPrefestContext = createContext<MapPrefest | null>(null);

/** Режим «до свята» або `null` (жива мапа). */
export function useMapPrefest(): MapPrefest | null {
  return useContext(MapPrefestContext);
}

'use client';

import { useMemo } from 'react';
import type { MapPrefest } from '@/components/map/mapPrefest';
import { useOfferWindows } from '@/components/offers/useOfferWindows';

/**
 * Мапа передстартового сайту (пакет 5.9): у вікні країни — плашка «Кімната країни», як на Vercel; «Додати в графік» —
 * той самий шлях, що в «Моєму графіку» (з пасом — графік, без пасу — вікно паса).
 */
export function useSiteMapPrefest(): Partial<MapPrefest> {
  const { requestSchedule } = useOfferWindows();
  return useMemo(() => ({ room: true, onToggleSchedule: (eventId: string) => requestSchedule(eventId) }), [requestSchedule]);
}

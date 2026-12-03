'use client';

/**
 * «Рейтинг святкувань» мовного дерева (пакет 3.5, рішення власника 2026-12-02) — наявна сторінка сайту свята
 * (`components/rating/RatingPage`) до першої півночі: плашка «Оцінювання ще не почалось» з відліком, заглушка «Жодне
 * святкування ще не завершилось», «Ще попереду» — ті самі 18 міст, що графік святкувань головної
 * (`PRELAUNCH_CELEBRATIONS`, +14 Кірітіматі … −10 Гонолулу), і «Рейтинг у чотирьох числах». Оцінок немає (сервер
 * рейтингу — SPEC-19b): дошка — підміна `lib/prelaunch/noApi/rating.ts`.
 */
import { useMemo } from 'react';
import { usePrefest } from '@/components/prefest/PrefestContext';
import { RatingPage, type RatingAheadItem } from '@/components/rating/RatingPage';

export function RatingPrelaunch() {
  const { model } = usePrefest();
  const ahead = useMemo<RatingAheadItem[]>(
    () =>
      model.celebrations.map((c) => ({
        eventId: `${c.iso}:${c.zoneId}`,
        city: c.city,
        flagCode: c.flagCode,
        midnightMs: c.midnightMs,
      })),
    [model],
  );
  return <RatingPage ahead={ahead} preStart />;
}

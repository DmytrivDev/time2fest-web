'use client';

/**
 * «Мій паспорт Нових років» мовного дерева (пакет 3.3, рішення власника 2026-12-02) — наявна сторінка сайту свята
 * (`components/passport/PassportPage`) до свята: гість чи аватар і нік, усе по нулю, без паса — «Твій шлях на мапі» з
 * «Оформити пас» (картка оформлення з входом у бічній панелі, як на `/pass/`), «Наступний штамп» — місто графіка
 * святкувань головної цього поясу (першим — Кірітіматі), «Як збирати штампи».
 */
import { useCallback } from 'react';
import { usePrefest } from '@/components/prefest/PrefestContext';
import { PassportPage } from '@/components/passport/PassportPage';

export function PassportPrelaunch() {
  const { model } = usePrefest();
  const nextPlaceName = useCallback(
    (zoneId: string) => model.celebrations.find((c) => c.zoneId === zoneId)?.city,
    [model],
  );
  return <PassportPage nextPlaceName={nextPlaceName} />;
}

'use client';

/**
 * «Мій паспорт Нових років» мовного дерева (пакет 3.3, рішення власника 2026-12-02) — наявна сторінка сайту свята
 * (`components/passport/PassportPage`) до свята: гість чи аватар і нік, усе по нулю, без паса — «Твій шлях на мапі» з
 * «Оформити пас» (картка оформлення з входом у бічній панелі, як на `/pass/`), «Наступний штамп» — місто графіка
 * святкувань головної цього поясу (першим — Кірітіматі), «Як збирати штампи». Місто в підзаголовку — мовою сторінки
 * («Київ», а не «Kyiv»); міста немає в каталозі — пояс «UTC+2».
 */
import { useCallback } from 'react';
import { usePrefest } from '@/components/prefest/PrefestContext';
import { PassportPage } from '@/components/passport/PassportPage';
import { KitScene } from './KitScene';
import { utcLabel, viewerTimeZone, zoneOffsetMinutes } from '@/lib/i18n/time';
import { getData } from '@/lib/data/load';
import { kitSceneOfEvent } from '@/lib/scene/kitScene';

export function PassportPrelaunch() {
  const { site } = usePrefest();
  const zoneLabel = useCallback(() => {
    const tz = viewerTimeZone();
    return site?.zoneCity(tz) || utcLabel(zoneOffsetMinutes(Date.now(), tz));
  }, [site]);
  // «Наступний штамп» — справжня сцена місця події (пакет 4.10); сцени немає — синій прямокутник.
  const nextScene = useCallback((eventId: string) => <KitScene scene={kitSceneOfEvent(getData(), eventId)} />, []);
  return <PassportPage zoneLabel={zoneLabel} nextScene={nextScene} />;
}

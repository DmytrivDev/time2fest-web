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
import { KitScene, kitSceneFor } from './KitScene';
import { utcLabel, viewerTimeZone, zoneOffsetMinutes } from '@/lib/i18n/time';
import { getData } from '@/lib/data/load';
import { zoneRepresentative } from '@/lib/prelaunch/zoneRepresentative';

export function PassportPrelaunch() {
  const { model, site } = usePrefest();
  // Обличчя поясу — одне джерело для обох станів (`zoneRepresentative`); назва міста — з каталогу мовою сторінки.
  const nextPlaceName = useCallback((zoneId: string) => {
    const e = zoneRepresentative(getData(), zoneId);
    return e ? getData().citiesById.get(e.cityId)?.name.uk : undefined;
  }, []);
  const zoneLabel = useCallback(() => {
    const tz = viewerTimeZone();
    return site?.zoneCity(tz) || utcLabel(zoneOffsetMinutes(Date.now(), tz));
  }, [site]);
  // «Наступний штамп» — справжня сцена країни графіка цього поясу (пакет 4.10); сцени немає — синій прямокутник.
  const nextScene = useCallback(
    (zoneId: string) => {
      const iso = zoneRepresentative(getData(), zoneId)?.countryIso;
      return <KitScene scene={iso ? kitSceneFor(model, iso, zoneId) : undefined} />;
    },
    [model],
  );
  return <PassportPage nextPlaceName={nextPlaceName} zoneLabel={zoneLabel} nextScene={nextScene} />;
}

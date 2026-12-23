'use client';

/**
 * Налаштування кабінету в повному сайті (SPEC-22b паритет D, рядок 20): формат часу 12/24 год і «Країна й часовий пояс»
 * діють на весь час сторінки — так само, як на time2fest.com (`components/prelaunch/SiteProvider`). Ті самі функції
 * (`useDeviceSettings`, `homeZoneChoice`), каталог — `getData()` мовою збірки. Ставить їх `TimeProvider` повного сайту.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { getData } from '@/lib/data/load';
import { setTimeHour12, setViewerZoneChoice } from '@/lib/i18n/time';
import { homeZoneChoice, useDeviceSettings } from '@/lib/prelaunch/accountSettings';

const noopSubscribe = () => () => undefined;

/**
 * Ставить формат годин і обраний пояс (глобально для `formatClock`/`viewerTimeZone`) на кожен рендер; повертає ключ
 * налаштувань — його зміна оновлює контекст часу, і всі, хто показує час, малюються наново.
 * До гідратації — типові (24 год, пояс пристрою), як у статичному HTML.
 */
export function useApplyDeviceSettings(): string {
  // Гідратація — типові (сервер їх і намалював); після неї й на переходах між сторінками — вибір людини.
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const device = useDeviceSettings(hydrated);
  const choice = useMemo(
    () => homeZoneChoice(getData(), device.homeCountry, device.homeZoneId),
    [device.homeCountry, device.homeZoneId],
  );
  setTimeHour12(device.hour12);
  setViewerZoneChoice(choice);
  return `${device.hour12 ? 12 : 24}|${choice?.timeZone ?? ''}|${choice?.label ?? ''}`;
}

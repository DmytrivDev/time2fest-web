'use client';

/**
 * «Мій графік» і чужий графік `/s/` повного сайту (SPEC-22b, як time2fest.com — `components/prelaunch/SchedulePrelaunch`):
 * картки країн у вікні поясу й заміни без трансляції — сцена набору «країна + пояс» (немає — синій прямокутник);
 * трансляція — мініатюра, як і досі. Демо — як було (нічого не ставить).
 */
import { useEffect } from 'react';
import { eventKitScene, kitArt, zoneKitScene } from '@/components/player/KitArt';
import { getData } from '@/lib/data/load';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import type { ScheduleCountry } from '@/lib/schedule/scheduleCountry';
import { setScheduleArt } from './scheduleArt';

export function kitScheduleArt(c: ScheduleCountry) {
  // Регіон США - власна сцена регіону (Маямі, Сіетл), країна - сцена поясу.
  if (c.key !== c.iso) return kitArt(eventKitScene(c.eventId));
  const zoneId = getData().eventsById.get(c.eventId)?.zoneId;
  return kitArt(zoneId ? zoneKitScene(c.iso, zoneId) : undefined);
}

export function KitScheduleArt({ full = FULL_SITE_BUILD }: { full?: boolean } = {}): null {
  // Вікна поясу й заміни живуть у менеджері вікон, поза деревом сторінки, — тому сховище, а не контекст.
  useEffect(() => (full ? setScheduleArt(kitScheduleArt) : undefined), [full]);
  return null;
}

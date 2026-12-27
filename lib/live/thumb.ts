import { getStreamChains } from '@/lib/api/hooks/live';
import { getData } from '@/lib/data/load';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import type { StreamRowData } from '@/lib/live/countryData';
import { kitSceneOfEvent } from '@/lib/scene/kitScene';
import { sceneUrl } from '@/lib/scene/sceneImage';
import { sceneEventId } from './sceneId';

/** Мала картинка сцени набору події (webp 800); немає растру — файл сцени, немає сцени — `undefined`. */
export function sceneThumb(eventId: string): string | undefined {
  const scene = FULL_SITE_BUILD ? kitSceneOfEvent(getData(), eventId) : undefined;
  return scene ? sceneUrl(scene.wide?.raster?.small ?? scene.src) : undefined;
}

/**
 * Мініатюра вікна кімнати: трансляція без картинки (не YouTube, місце, чиєї трансляції ще немає) — сцена свого місця, а не
 * порожня плитка (власник 2026-12-27).
 */
export function windowThumb(row: Pick<StreamRowData, 'id' | 'eventId'>): string | undefined {
  return thumbOf(row) ?? sceneThumb(row.eventId);
}

/** Мініатюра YouTube джерела (mqdefault, 320 × 180) чи сцени відліку (`scene:<eventId>`); інші платформи — немає. */
export function thumbOf(row: Pick<StreamRowData, 'id' | 'eventId'>): string | undefined {
  const scene = sceneEventId(row.id);
  if (scene) return sceneThumb(scene);
  const src = getStreamChains().get(row.eventId)?.sources.find((x) => x.id === row.id);
  return src?.platform === 'youtube' && src.videoId ? `https://i.ytimg.com/vi/${src.videoId}/mqdefault.jpg` : undefined;
}

/**
 * Сцени карток «Розклад головної сторінки» (рішення власника 2026-12-29: замість фото - наші сцени). Рахує сервер сторінки:
 * у браузер ідуть готові адреси 18 карток, а не весь перелік сцен (`raster.json`).
 */
import type { Dataset } from '@/lib/data/types';
import { PRELAUNCH_CELEBRATIONS } from '@/lib/prelaunch/celebrations';
import { ZONE_FACE_CITY } from '@/lib/prelaunch/zoneRepresentative';
import { kitSceneOfCity, kitSceneOfZone } from './kitScene';
import { railSceneKey, type RailScenes } from './railSceneKey';
import { sceneImage, type SceneImage } from './sceneImage';

/** Картка 16:9, сцена 21:9 на всю її висоту: видима ширина картинки - 1,31 ширини картки. */
const RAIL_SIZES = '(max-width: 768px) 400px, 460px';

export function railScenes(data: Dataset): RailScenes {
  const out: Record<string, SceneImage> = {};
  for (const c of PRELAUNCH_CELEBRATIONS) {
    const city = ZONE_FACE_CITY[c.zoneId];
    const scene = (city ? kitSceneOfCity(data, city) : undefined) ?? kitSceneOfZone(data, c.iso, c.zoneId);
    if (scene) out[railSceneKey(c)] = sceneImage(scene, RAIL_SIZES);
  }
  return out;
}

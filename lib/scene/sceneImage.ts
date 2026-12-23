/**
 * Адреса й атрибути картинки сцени набору — одне джерело для `<img>` сцени (`RasterSceneArt`, `KitSceneArt`) і для
 * `<link rel="preload">` (`preloadKitScene`): браузер бере попередньо завантажену картинку, лише коли `href` / `srcset` /
 * `sizes` збігаються.
 *
 * `+` у назві файла (`KI-utc+1400-wide.webp`) кодуємо як `%2B`: хостинг відповідав на `+` редиректом 307 на `%2B` - зайвий
 * обмін із сервером для кожної сцени поясу зі знаком «+» (дзеркало, 2026-12-22).
 */
import type { SceneFile } from '@/lib/prelaunch/kits';

export const sceneUrl = (src: string): string => src.replace(/\+/g, '%2B');

export interface SceneImage {
  src: string;
  srcSet?: string;
  sizes?: string;
}

/** Атрибути `<img>` сцени: растр — `srcSet` (webp 800 і повний) з `sizes`; інакше лише `src`. */
export function sceneImage(scene: SceneFile, sizes: string): SceneImage {
  const src = sceneUrl(scene.src);
  const r = scene.wide?.raster;
  return r ? { src, srcSet: `${sceneUrl(r.small)} 800w, ${src} ${r.width}w`, sizes } : { src };
}

/**
 * Растрова сцена набору країни (`content/prelaunch/scenes/raster.json`, Nano Banana 3, 1920×823; рішення власника
 * 2026-12-18) — замість SVG `WideSceneArt` на сторінці країни, у кімнаті, паспорті, «Моєму графіку» й вечірці.
 * Окремий модуль передстартового сайту: стилі демо (`WideSceneArt.module.css`) не змінюються (перевірка `demo-unchanged`).
 */
import type { CSSProperties } from 'react';
import type { SceneFile } from '@/lib/prelaunch/kits';
import s from './rasterScene.module.css';

/** Сцена з `raster.json` (`sceneFile` дає `wide.raster`). */
export const isRasterScene = (scene: SceneFile | undefined): scene is SceneFile & { wide: { raster: object } } =>
  Boolean(scene?.wide?.raster);

export function RasterSceneArt({
  scene,
  sizes = '100vw',
}: {
  scene: SceneFile;
  /** `sizes` для `srcSet` (webp 800 і 1920): малі слоти — свої. */
  sizes?: string | undefined;
}) {
  const r = scene.wide?.raster;
  const style = {
    ...(scene.wide?.sky ? { '--scene-sky': scene.wide.sky } : {}),
    ...(scene.wide?.water ? { '--scene-water': scene.wide.water } : {}),
  } as CSSProperties;
  return (
    <div className={s.box} style={style} aria-hidden="true" data-scene-raster="">
      {/* eslint-disable-next-line @next/next/no-img-element -- статичний растр сцени (статичний експорт, без next/image) */}
      <img
        src={scene.src}
        srcSet={r ? `${r.small} 800w, ${scene.src} ${r.width}w` : undefined}
        sizes={r ? sizes : undefined}
        alt=""
        decoding="async"
        className={s.img}
      />
      <span className={s.shade} />
    </div>
  );
}

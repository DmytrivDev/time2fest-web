'use client';

/**
 * Растрова сцена набору країни (`content/prelaunch/scenes/raster.json`, Nano Banana 3, 1920×823; рішення власника
 * 2026-12-18) — замість SVG `WideSceneArt` на сторінці країни, у кімнаті, паспорті, «Моєму графіку» й вечірці.
 * Окремий модуль передстартового сайту: стилі демо (`WideSceneArt.module.css`) не змінюються (перевірка `demo-unchanged`).
 */
import type { CSSProperties } from 'react';
import type { SceneFile } from '@/lib/prelaunch/kits';
import { sceneImage } from '@/lib/scene/sceneImage';
import { useImageLoaded } from '@/lib/scene/useImageLoaded';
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
  // Ті самі `src` / `srcSet` / `sizes`, що в `<link rel="preload">` сцени (`preloadKitScene`).
  const img = sceneImage(scene, sizes ?? '100vw');
  const { loaded, ref, onLoad } = useImageLoaded(img.src);
  const style = {
    ...(scene.wide?.sky ? { '--scene-sky': scene.wide.sky } : {}),
    ...(scene.wide?.water ? { '--scene-water': scene.wide.water } : {}),
  } as CSSProperties;
  return (
    <div className={s.box} style={style} aria-hidden="true" data-scene-raster="">
      {/* Скелетон (2026-12-22): відблиск на тлі неба, поки растр не намальовано; відлік і назва сцени — одразу, поверх. */}
      {loaded ? null : <span className="t2f-shine" data-scene-wait="" />}
      {/* eslint-disable-next-line @next/next/no-img-element -- статичний растр сцени (статичний експорт, без next/image) */}
      <img
        ref={ref}
        onLoad={onLoad}
        src={img.src}
        srcSet={img.srcSet}
        sizes={img.srcSet ? img.sizes : undefined}
        alt=""
        decoding="async"
        className={s.img}
      />
      <span className={s.shade} />
    </div>
  );
}

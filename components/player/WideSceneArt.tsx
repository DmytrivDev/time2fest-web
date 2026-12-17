/** Широка сцена набору країни (SVG 480×200 чи растр 1920×823) у сцені відліку — кадрування в `WideSceneArt.module.css`. */
import type { CSSProperties } from 'react';
import s from './WideSceneArt.module.css';

/** Растрова сцена: мала копія для `srcSet` і розмір повної. */
export interface WideSceneRaster {
  small: string;
  width: number;
  height: number;
}

export function WideSceneArt({
  src,
  sky,
  water,
  raster,
  sizes = '100vw',
}: {
  src: string;
  sky?: string | undefined;
  water?: string | undefined;
  /** Растр (`raster.json`): `cover` і на вузькій рамці, м'який темний градієнт ліворуч під текстом. */
  raster?: WideSceneRaster | undefined;
  /** `sizes` для `srcSet` растру: малі слоти (паспорт, графік) — свої. */
  sizes?: string | undefined;
}) {
  const style = {
    ...(sky ? { '--scene-sky': sky } : {}),
    ...(water ? { '--scene-water': water } : {}),
  } as CSSProperties;
  return (
    <div className={s.box} style={style} aria-hidden="true" data-scene-raster={raster ? '' : undefined}>
      {raster ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- статичний растр сцени (статичний експорт, без next/image) */}
          <img
            src={src}
            srcSet={`${raster.small} 800w, ${src} ${raster.width}w`}
            sizes={sizes}
            alt=""
            decoding="async"
            className={`${s.img} ${s.raster}`}
          />
          <span className={s.shade} />
        </>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- статичний SVG сцени
        <img src={src} alt="" className={s.img} />
      )}
    </div>
  );
}

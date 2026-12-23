'use client';

/**
 * Картинка вже намальована? Для скелетона з відблиском під фото чи сценою (2026-12-22): поки `false`, під `<img>` лежить
 * `t2f-shine` (стиль скелетонів сайту; з `prefers-reduced-motion` — без відблиску), потім його прибираємо. Картинка, що
 * завантажилась ще до гідратації (статичний HTML), ловиться через `complete` у `ref`. Нове `src` — знову `false`.
 */
import { useCallback, useState } from 'react';

export function useImageLoaded(src: string | undefined) {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const ref = useCallback(
    (el: HTMLImageElement | null) => {
      if (el && el.complete && el.naturalWidth > 0 && src) setLoadedSrc(src);
    },
    [src],
  );
  const onLoad = useCallback(() => {
    if (src) setLoadedSrc(src);
  }, [src]);
  return { loaded: !!src && loadedSrc === src, ref, onLoad };
}

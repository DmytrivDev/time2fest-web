import { useLayoutEffect, type RefObject } from 'react';
import { tvLeftWidth, tvRoomy, tvScale } from './tvScale';

/**
 * Ставить масштаб прямо на елемент (CSS-змінні) у тому самому обробнику `resize`, без рендеру React: хост плеєра
 * міряє слот у `ResizeObserver` документа вже з новим масштабом, тож відео не відстає від слоту.
 */
export function useTvScale(ref: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = () => {
      const { scale, width, height } = tvScale(window.innerWidth, window.innerHeight);
      el.style.setProperty('--tv-s', String(scale));
      el.style.setProperty('--tv-w', `${width}px`);
      el.style.setProperty('--tv-h', `${height}px`);
      const roomy = tvRoomy(width, height);
      el.toggleAttribute('data-roomy', roomy);
      el.style.setProperty('--tv-cols', roomy ? `${tvLeftWidth(height)}px minmax(0, 1fr)` : '65fr 35fr');
    };
    apply();
    window.addEventListener('resize', apply);
    return () => window.removeEventListener('resize', apply);
  }, [ref]);
}
